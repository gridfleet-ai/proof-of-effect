// Deterministic JSON encoding and SHA-256 helpers shared by every module.
import crypto from 'node:crypto';

/**
 * Canonical JSON: object keys sorted by code point, no whitespace, no undefined.
 * Throws on values that do not round-trip through JSON (NaN, Infinity, BigInt,
 * functions, symbols, cycles), so two parties hashing the same record get the
 * same bytes or an error, never two different hashes.
 */
export function canonicalize(value) {
  return encode(value, new Set());
}

function encode(v, seen) {
  if (v === null) return 'null';
  switch (typeof v) {
    case 'string':
      return JSON.stringify(v);
    case 'boolean':
      return v ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(v)) throw new TypeError('canonicalize: non-finite number');
      return JSON.stringify(v);
    case 'object': {
      if (seen.has(v)) throw new TypeError('canonicalize: cycle');
      seen.add(v);
      let out;
      if (Array.isArray(v)) {
        out = '[' + v.map((x) => (x === undefined ? 'null' : encode(x, seen))).join(',') + ']';
      } else {
        const proto = Object.getPrototypeOf(v);
        if (proto !== Object.prototype && proto !== null) {
          throw new TypeError('canonicalize: only plain objects are allowed');
        }
        const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
        out = '{' + keys.map((k) => JSON.stringify(k) + ':' + encode(v[k], seen)).join(',') + '}';
      }
      seen.delete(v);
      return out;
    }
    default:
      throw new TypeError('canonicalize: unsupported type ' + typeof v);
  }
}

/** SHA-256 of a string (UTF-8) or Buffer/Uint8Array, as lowercase hex. */
export function sha256Hex(content) {
  if (typeof content !== 'string' && !(content instanceof Uint8Array)) {
    throw new TypeError('sha256Hex: content must be a string, Buffer or Uint8Array');
  }
  return crypto.createHash('sha256').update(content).digest('hex');
}

/** HMAC-SHA256 as lowercase hex. */
export function hmacHex(key, content) {
  return crypto.createHmac('sha256', key).update(content).digest('hex');
}

/** Constant-time comparison of two hex strings of equal length. */
export function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

export const HEX64 = /^[0-9a-f]{64}$/;

/** Resolve a `now` option (ms number, Date, or undefined) to epoch milliseconds. */
export function nowMs(now) {
  if (now === undefined) return Date.now();
  const t = now instanceof Date ? now.getTime() : now;
  if (typeof t !== 'number' || !Number.isFinite(t)) throw new TypeError('now must be a finite ms timestamp or Date');
  return t;
}
