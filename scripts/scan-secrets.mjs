// Pre-release secret and PII scan over this package. Exits 1 on any finding.
// Patterns are assembled from fragments so this file does not match itself.
// Run: node scripts/scan-secrets.mjs [dir]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const SKIP_DIRS = new Set(['node_modules', '.git']);
const ALLOWED_EMAILS = new Set(['hello' + '@' + 'gridfleet.ai']);
// RFC 2606 / RFC 6761 reserved names are safe placeholders.
const RESERVED_EMAIL_DOMAIN = /(^|\.)(example|test|invalid|localhost)$|^example\.(com|org|net)$/i;

const R = (s, f = 'g') => new RegExp(s, f);
const PATTERNS = [
  ['windows user path', R('[A-Za-z]:[\\\\/]+' + 'Users[\\\\/]', 'gi')],
  ['unix home path', R('(^|[\\s"\'`(])/' + '(home|Users)/[A-Za-z0-9._-]+', 'g')],
  ['GitHub token', R('\\b(gh[pousr]_[A-Za-z0-9]{30,}|github' + '_pat_[A-Za-z0-9_]{20,})')],
  ['OpenAI/Anthropic-style key', R('\\bsk-(ant-)?[A-Za-z0-9_-]{20,}')],
  ['Slack token', R('\\bxox[abprs]-[A-Za-z0-9-]{10,}')],
  ['AWS access key', R('\\bA' + 'KIA[0-9A-Z]{16}\\b')],
  ['Google API key', R('\\bAI' + 'za[0-9A-Za-z_-]{35}\\b')],
  ['Stripe key', R('\\b(sk|rk|pk)_(live|test)_[A-Za-z0-9]{16,}')],
  ['Resend key', R('\\bre_[A-Za-z0-9]{16,}_[A-Za-z0-9]{8,}')],
  ['private key block', R('-----BEGIN [A-Z ]*PRIVATE ' + 'KEY-----')],
  ['JWT', R('\\beyJ[A-Za-z0-9_-]{10,}\\.eyJ[A-Za-z0-9_-]{10,}')],
  ['bearer token', R('Bearer\\s+[A-Za-z0-9._~+/-]{20,}')],
  ['secret assignment', R('(api[_-]?key|secret|passw(or)?d|access[_-]?token)\\s*[:=]\\s*["\'][^"\'\\s]{12,}["\']', 'gi')],
  ['private IPv4', R('\\b(10\\.\\d{1,3}|192\\.168|172\\.(1[6-9]|2\\d|3[01])|100\\.(6[4-9]|[7-9]\\d|1[01]\\d|12[0-7]))\\.\\d{1,3}\\.\\d{1,3}\\b')],
  ['internal hostname', R('\\b[A-Za-z0-9-]+\\.(local|lan|internal|corp|ts\\.net)\\b', 'gi')],
  ['phone number', R('\\b\\(?\\d{3}\\)?[-. ]\\d{3}[-. ]\\d{4}\\b')],
];
const EMAIL = R('[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+\\.)+[A-Za-z]{2,}');

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) yield* walk(path.join(dir, e.name));
    } else if (e.isFile()) yield path.join(dir, e.name);
  }
}

const findings = [];
let files = 0;
for (const file of walk(root)) {
  const buf = fs.readFileSync(file);
  if (buf.includes(0)) continue; // binary
  files++;
  const rel = path.relative(root, file).split(path.sep).join('/');
  buf.toString('utf8').split('\n').forEach((line, i) => {
    for (const [label, re] of PATTERNS) {
      re.lastIndex = 0;
      const m = re.exec(line);
      if (m) findings.push(`${rel}:${i + 1}: ${label}: ${redact(m[0])}`);
    }
    for (const m of line.matchAll(EMAIL)) {
      const addr = m[0].toLowerCase();
      const domain = addr.split('@')[1];
      if (!ALLOWED_EMAILS.has(addr) && !RESERVED_EMAIL_DOMAIN.test(domain)) findings.push(`${rel}:${i + 1}: email: ${redact(m[0])}`);
    }
  });
}

function redact(s) {
  return s.length > 12 ? s.slice(0, 6) + '...' + '(' + s.length + ' chars)' : s;
}

console.log(`scanned ${files} text files under ${path.basename(root)}`);
if (findings.length) {
  findings.forEach((f) => console.log('FINDING ' + f));
  console.log(`NOT CLEAN: ${findings.length} finding(s)`);
  process.exit(1);
}
console.log('CLEAN: 0 findings');
