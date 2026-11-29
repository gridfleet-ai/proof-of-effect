// Runs the test suite, the self-mutation check and the secret scan as hidden
// child processes (windowsHide: true, so no console window opens on Windows)
// and prints each command's exact output and exit code.
// Run: node scripts/run-hidden.mjs [--out <file>]   (--out also writes a UTF-8 copy)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const steps = [
  ['node --test --test-reporter=spec', ['--test', '--test-reporter=spec']],
  ['node scripts/mutate-self.mjs', ['scripts/mutate-self.mjs']],
  ['node scripts/scan-secrets.mjs', ['scripts/scan-secrets.mjs']],
];
const outIdx = process.argv.indexOf('--out');
const outFile = outIdx > 0 ? process.argv[outIdx + 1] : null;
let log = '';
const emit = (s) => {
  process.stdout.write(s);
  log += s;
};
let worst = 0;
for (const [label, args] of steps) {
  const r = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 600000 });
  emit(`===== $ ${label}\n`);
  emit((r.stdout || '') + (r.stderr || ''));
  emit(`===== exit ${r.status}\n\n`);
  if (r.status !== 0) worst = 1;
}
emit(`node ${process.version} on ${process.platform}, finished ${new Date().toISOString()}\n`);
if (outFile) fs.writeFileSync(outFile, log, 'utf8');
process.exit(worst);
