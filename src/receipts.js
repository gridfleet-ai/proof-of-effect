// Effect receipts: an append-only, hash-chained JSONL log of agent actions.
//
// Each line is one receipt. A receipt records what the agent did (action), the
// evidence that it had an effect in the world (a content hash, a provider ID or
// a URL), and the hash of the previous receipt. verifyReceipts() recomputes the
// chain and reports tampering, deletion, insertion, reordering and torn writes.
import fs from 'node:fs';
import { canonicalize, sha256Hex, hmacHex, safeEqualHex, HEX64, nowMs } from './canonical.js';

export const GENESIS = '0'.repeat(64);
const MAX_ACTION = 200;
const MAX_PROVIDER_ID = 512;

export class ReceiptError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'ReceiptError';
    this.code = code;
  }
}

/**
 * Returns null when `effect` carries at least one valid piece of evidence and no
 * invalid one, otherwise a refusal reason. Exit codes, "ok": true and similar
 * self-reports are not evidence: an effect needs something a third party can check.
 */
export function checkEffect(effect) {
  if (!effect || typeof effect !== 'object' || Array.isArray(effect)) return 'effect_not_object';
  let evidence = 0;
  if (effect.sha256 !== undefined) {
    if (typeof effect.sha256 !== 'string' || !HEX64.test(effect.sha256)) return 'invalid_sha256';
    evidence++;
  }
  if (effect.providerId !== undefined) {
    if (typeof effect.providerId !== 'string' || !effect.providerId.trim() || effect.providerId.length > MAX_PROVIDER_ID) {
      return 'invalid_provider_id';
    }
    evidence++;
  }
  if (effect.url !== undefined) {
    let u;
    try {
      u = new URL(effect.url);
    } catch {
      return 'invalid_url';
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'invalid_url';
    evidence++;
  }
  return evidence ? null : 'no_evidence';
}

function checkAction(action) {
  return typeof action === 'string' && action.trim() && action.length <= MAX_ACTION ? null : 'invalid_action';
}

function hashRecord(body, key) {
  const bytes = canonicalize(body);
  return key ? hmacHex(key, bytes) : sha256Hex(bytes);
}

/**
 * Verify receipt text (the full JSONL content). Pure: no file access.
 * Options: key (HMAC key; when given, every receipt must be keyed), anchor
 * ({ seq, hash } recorded somewhere the log writer cannot rewrite; detects
 * truncation of the tail, which a bare hash chain cannot).
 */
export function verifyReceiptText(text, { key, anchor } = {}) {
  const errors = [];
  const records = [];
  if (typeof text !== 'string') {
    return { ok: false, count: 0, head: null, errors: [{ line: 0, reason: 'unreadable' }] };
  }
  if (text.length && !text.endsWith('\n')) errors.push({ line: text.split('\n').length, reason: 'torn_tail' });
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();

  let expectedPrev = GENESIS;
  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const raw = lines[i].replace(/\r$/, '');
    let r;
    try {
      r = JSON.parse(raw);
    } catch {
      errors.push({ line: lineNo, reason: 'malformed_json' });
      expectedPrev = null; // the chain cannot be followed through a broken line
      continue;
    }
    if (!r || typeof r !== 'object' || Array.isArray(r)) {
      errors.push({ line: lineNo, reason: 'malformed_json' });
      expectedPrev = null;
      continue;
    }
    const fail = (reason) => errors.push({ line: lineNo, seq: r.seq, reason });
    if (r.v !== 1) fail('unsupported_version');
    if (r.seq !== i) fail('seq_mismatch');
    if (expectedPrev !== null && r.prev !== expectedPrev) fail('prev_mismatch');
    if (typeof r.hash !== 'string' || !HEX64.test(r.hash)) fail('invalid_hash_field');

    if (r.alg === 'hmac-sha256') {
      if (!key) fail('key_required');
    } else if (r.alg === 'sha256') {
      if (key) fail('unkeyed_receipt');
    } else {
      fail('unknown_alg');
    }
    const useKey = r.alg === 'hmac-sha256' ? key : undefined;
    if ((r.alg === 'sha256' || (r.alg === 'hmac-sha256' && key)) && typeof r.hash === 'string') {
      const { hash, ...body } = r;
      let expected = null;
      try {
        expected = hashRecord(body, useKey);
      } catch {
        fail('uncanonical_record');
      }
      if (expected !== null && !safeEqualHex(expected, hash)) fail('hash_mismatch');
    }
    const ar = checkAction(r.action);
    if (ar) fail(ar);
    const er = checkEffect(r.effect);
    if (er) fail(er);

    records.push(r);
    expectedPrev = typeof r.hash === 'string' ? r.hash : null;
  }

  if (anchor !== undefined) {
    if (!anchor || !Number.isInteger(anchor.seq) || anchor.seq < 0 || typeof anchor.hash !== 'string') {
      errors.push({ line: 0, reason: 'invalid_anchor' });
    } else if (lines.length <= anchor.seq) {
      errors.push({ line: 0, seq: anchor.seq, reason: 'truncated_below_anchor' });
    } else {
      const at = records.find((x) => x.seq === anchor.seq);
      if (!at || !safeEqualHex(String(at.hash), anchor.hash)) errors.push({ line: 0, seq: anchor.seq, reason: 'anchor_mismatch' });
    }
  }

  const last = records[records.length - 1];
  return {
    ok: errors.length === 0,
    count: lines.length,
    head: last ? { seq: last.seq, hash: last.hash } : null,
    errors,
  };
}

/** Verify a receipt file. An unreadable file is a failure, never an empty success. */
export function verifyReceipts(file, opts = {}) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return { ok: false, count: 0, head: null, errors: [{ line: 0, reason: e.code === 'ENOENT' ? 'missing_file' : 'unreadable' }] };
  }
  return verifyReceiptText(text.replace(/^﻿/, ''), opts);
}

/**
 * Append one receipt. The existing chain is verified first; a broken chain is
 * never extended, because a new valid receipt on top would hide the damage.
 * A sibling `<file>.lock` (created exclusively) serialises writers; if it exists
 * the append refuses rather than waits.
 *
 * entry: { action, effect, actor?, meta? }
 * opts:  { now?, key? }
 */
export function appendReceipt(file, entry, opts = {}) {
  const { now, key } = opts;
  if (!entry || typeof entry !== 'object') throw new ReceiptError('INVALID_ENTRY', 'entry must be an object');
  const ar = checkAction(entry.action);
  if (ar) throw new ReceiptError('INVALID_ENTRY', ar);
  const er = checkEffect(entry.effect);
  if (er) throw new ReceiptError('NO_EVIDENCE', er);
  if (entry.actor !== undefined && (typeof entry.actor !== 'string' || !entry.actor.trim())) {
    throw new ReceiptError('INVALID_ENTRY', 'invalid_actor');
  }

  const lock = file + '.lock';
  let fd;
  try {
    fd = fs.openSync(lock, 'wx');
  } catch (e) {
    throw new ReceiptError(e.code === 'EEXIST' ? 'LOCKED' : 'UNWRITABLE', 'cannot take ' + (e.code || 'lock'));
  }
  try {
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
    } catch (e) {
      if (e.code !== 'ENOENT') throw new ReceiptError('UNREADABLE', 'existing log unreadable');
    }
    const v = verifyReceiptText(text, { key });
    if (!v.ok) {
      const first = v.errors[0];
      throw new ReceiptError('CHAIN_BROKEN', `line ${first.line}: ${first.reason}`);
    }
    const body = {
      v: 1,
      seq: v.count,
      at: new Date(nowMs(now)).toISOString(),
      alg: key ? 'hmac-sha256' : 'sha256',
      action: entry.action,
      effect: entry.effect,
      prev: v.head ? v.head.hash : GENESIS,
    };
    if (entry.actor !== undefined) body.actor = entry.actor;
    if (entry.meta !== undefined) body.meta = entry.meta;
    const receipt = { ...body, hash: hashRecord(body, key) };
    fs.appendFileSync(file, JSON.stringify(receipt) + '\n');
    return receipt;
  } finally {
    fs.closeSync(fd);
    fs.rmSync(lock, { force: true });
  }
}
