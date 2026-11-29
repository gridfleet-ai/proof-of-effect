import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const example = fileURLToPath(new URL('../examples/quickstart.mjs', import.meta.url));

test('README quickstart runs end to end and refuses the second use', () => {
  const r = spawnSync(process.execPath, [example], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /mutants killed \d+\/\d+ \(100%\) -> OK/);
  assert.match(r.stdout, /verify: \{"ok":true,"count":1/);
  assert.match(r.stdout, /second use refused: REUSED/);
});
