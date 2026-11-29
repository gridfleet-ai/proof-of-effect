// Byte-bound approvals: a human "yes" that is bound to the SHA-256 of the exact
// content that was reviewed, carries the approver's own words, expires, and can
// be used once. Prose ("looks good, ship it") is never an approval; this object is.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { canonicalize, sha256Hex, hmacHex, safeEqualHex, HEX64, nowMs } from './canonical.js';

const ID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const DEFAULT_TTL_MS = 60 * 60 * 1000; // 1 hour
const DEFAULT_MAX_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const DEFAULT_SKEW_MS = 5 * 60 * 1000; // 5 minutes
const MIN_WORDS = 3;

export class ApprovalError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'ApprovalError';
    this.code = code;
  }
}

function macBody(a) {
  const { mac, ...body } = a;
  return canonicalize(body);
}

/**
 * Mint an approval for `content` (string or bytes). Call this from the place a
 * human actually reviewed the bytes (a button, a signed CLI prompt), never from
 * the agent that wants the approval.
 *
 * opts: { approver, words, ttlMs?, now?, scope?, id?, key? }
 */
export function createApproval(content, opts = {}) {
  const { approver, words, ttlMs = DEFAULT_TTL_MS, now, scope, id, key } = opts;
  if (typeof approver !== 'string' || !approver.trim()) throw new ApprovalError('MALFORMED', 'approver required');
  if (typeof words !== 'string' || words.trim().length < MIN_WORDS) throw new ApprovalError('MALFORMED', 'approver words required');
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) throw new ApprovalError('MALFORMED', 'ttlMs must be positive');
  if (scope !== undefined && (typeof scope !== 'string' || !scope.trim())) throw new ApprovalError('MALFORMED', 'invalid scope');
  const issued = nowMs(now);
  const approval = {
    v: 1,
    id: id ?? crypto.randomUUID().replace(/-/g, ''),
    contentSha256: sha256Hex(content),
    approver: approver.trim(),
    words: words.trim(),
    issuedAt: new Date(issued).toISOString(),
    expiresAt: new Date(issued + ttlMs).toISOString(),
  };
  if (!ID_RE.test(approval.id)) throw new ApprovalError('MALFORMED', 'invalid id');
  if (scope !== undefined) approval.scope = scope;
  if (key) approval.mac = hmacHex(key, macBody(approval));
  return approval;
}

/**
 * Check an approval against content WITHOUT consuming it. Throws ApprovalError.
 * opts: { now?, scope?, key?, maxTtlMs?, skewMs? }
 */
export function verifyApproval(content, approval, opts = {}) {
  const { now, scope, key, maxTtlMs = DEFAULT_MAX_TTL_MS, skewMs = DEFAULT_SKEW_MS } = opts;
  const a = approval;
  if (!a || typeof a !== 'object' || Array.isArray(a) || a.v !== 1) throw new ApprovalError('MALFORMED', 'not an approval object');
  if (typeof a.id !== 'string' || !ID_RE.test(a.id)) throw new ApprovalError('MALFORMED', 'invalid id');
  if (typeof a.contentSha256 !== 'string' || !HEX64.test(a.contentSha256)) throw new ApprovalError('MALFORMED', 'invalid contentSha256');
  if (typeof a.approver !== 'string' || !a.approver.trim()) throw new ApprovalError('MALFORMED', 'approver missing');
  if (typeof a.words !== 'string' || a.words.trim().length < MIN_WORDS) throw new ApprovalError('MALFORMED', 'approver words missing');
  const issued = Date.parse(a.issuedAt);
  const expires = Date.parse(a.expiresAt);
  if (!Number.isFinite(issued) || !Number.isFinite(expires) || expires <= issued) throw new ApprovalError('MALFORMED', 'invalid validity window');

  if (key) {
    if (typeof a.mac !== 'string') throw new ApprovalError('BAD_MAC', 'approval is not keyed');
    let expected;
    try {
      expected = hmacHex(key, macBody(a));
    } catch {
      throw new ApprovalError('MALFORMED', 'approval not canonical');
    }
    if (!safeEqualHex(expected, a.mac)) throw new ApprovalError('BAD_MAC', 'approval was altered or minted without the key');
  }

  let actual;
  try {
    actual = sha256Hex(content);
  } catch {
    throw new ApprovalError('HASH_MISMATCH', 'content is not bytes or a string');
  }
  if (!safeEqualHex(actual, a.contentSha256)) throw new ApprovalError('HASH_MISMATCH', 'content differs from the reviewed bytes');

  if (scope !== undefined && a.scope !== scope) throw new ApprovalError('SCOPE_MISMATCH', 'approval was given for a different action');
  if (expires - issued > maxTtlMs) throw new ApprovalError('TTL_TOO_LONG', 'approval validity exceeds maxTtlMs');
  const t = nowMs(now);
  if (issued - t > skewMs) throw new ApprovalError('NOT_YET_VALID', 'approval issued in the future');
  if (t >= expires) throw new ApprovalError('EXPIRED', 'approval expired');
  return { id: a.id, contentSha256: a.contentSha256, approver: a.approver, words: a.words };
}

/**
 * Fail-closed gate in front of an irreversible action. Verifies the approval,
 * then consumes it by creating `<store>/<id>.used` exclusively. Consume happens
 * BEFORE the caller acts: if the action later crashes, the approval stays spent
 * and a human decides about a retry. No automatic second attempt.
 *
 * opts: { store (directory, required), now?, scope?, key?, maxTtlMs?, skewMs? }
 * Returns the verified approval summary plus the marker path. Throws ApprovalError.
 */
export function assertApproved(content, approval, opts = {}) {
  const { store } = opts;
  const ok = verifyApproval(content, approval, opts);
  if (typeof store !== 'string' || !store) throw new ApprovalError('STORE_UNREADABLE', 'no one-shot store configured');
  let st;
  try {
    st = fs.statSync(store);
  } catch {
    throw new ApprovalError('STORE_UNREADABLE', 'one-shot store missing or unreadable');
  }
  if (!st.isDirectory()) throw new ApprovalError('STORE_UNREADABLE', 'one-shot store is not a directory');
  const marker = path.join(store, ok.id + '.used');
  const record = JSON.stringify({ id: ok.id, contentSha256: ok.contentSha256, consumedAt: new Date(nowMs(opts.now)).toISOString() }) + '\n';
  try {
    fs.writeFileSync(marker, record, { flag: 'wx' });
  } catch (e) {
    if (e.code === 'EEXIST') throw new ApprovalError('REUSED', 'approval already used');
    throw new ApprovalError('STORE_UNREADABLE', 'cannot write one-shot marker (' + (e.code || 'error') + ')');
  }
  return { ...ok, marker };
}
