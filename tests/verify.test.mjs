// The programs in verify/ are models of what must not break (docs/proofs.md, section 5). Each one runs the tool's
// own functions and exits 0 when every property holds, or 1 with the steps that break one. Running them here means a
// change that breaks a property fails the suite, with no need for the 100x tool that keeps their ledger
// (verify/ledger.tsv). Each model is a program of its own, so the suite starts it with node and reads what it says.
// No model starts the Godot engine: the engine model uses stand-ins written as shell scripts.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ROOT } from './helpers.mjs';

const posix = process.platform !== 'win32';

function check(name) {
  const res = spawnSync(process.execPath, [join(ROOT, 'verify', `${name}.check.mjs`)], { cwd: ROOT, encoding: 'utf8', timeout: 240_000 });
  const said = `${res.stdout}${res.stderr}`;
  const failed = said.split('\n').filter((line) => /^FAIL\b/.test(line)).join('\n');
  assert.equal(res.status, 0, `verify/${name}.check.mjs did not pass:\n${failed || said.slice(-1500)}`);
  return res.stdout;
}

test('the planner never plans a fix it must not, for every set of fixes up to the bound', () => {
  assert.match(check('plan'), /Exhaustive/);
});

test('a run of fix writes only what it may, keeps what a fix must not touch and puts back a file that gets worse', { skip: !posix }, () => {
  assert.match(check('run'), /pass {2}inv:files-that-must-not-be-written-never-change/);
});

test('a second run of fix changes nothing, for every fixture that has a fix and for the demo', () => {
  assert.match(check('again'), /pass {2}inv:a-second-run-changes-nothing/);
});

test('the engine runner ends every run, keeps the engine in a home of its own and leaves nothing behind', { skip: !posix }, () => {
  assert.match(check('engine'), /pass {2}inv:every-run-ends-in-time/);
});

test('upgrade accounts for every matching and unmatched diagnostic exactly once', () => {
  assert.match(check('upgrade'), /pass  upgrade-occurrences/);
});

test('the search for a Godot binary reports a named path it cannot use and never picks it', { skip: !posix }, () => {
  assert.match(check('discovery'), /pass {2}inv:the-skipped-are-exactly-the-unusable-named-paths-each-with-its-reason/);
});

test('every property row of the ledger names a check that is in the folder and a failing run kept for it, and every waiver says why and names code that is there', () => {
  const rows = readFileSync(join(ROOT, 'verify', 'ledger.tsv'), 'utf8').trim().split('\n').slice(1).map((line) => line.split('\t'));
  const properties = rows.filter((row) => row[1] !== 'waived');
  const waivers = rows.filter((row) => row[1] === 'waived');
  assert.ok(properties.length >= 20, 'the ledger holds the rows of the properties');
  for (const [id, , , , , command, , red] of properties) {
    const file = /verify\/[\w.-]+\.check\.mjs/.exec(command)?.[0];
    if (file) assert.ok(existsSync(join(ROOT, file)), `${id}: ${file} is not in the folder`);
    assert.ok(red && existsSync(join(ROOT, red)), `${id}: ${red}, the run that failed on a planted defect, is not in the folder`);
  }
  for (const [id, , reason, covers, , command] of waivers) {
    assert.ok(reason.length >= 60, `${id}: a waiver says why no property was written`);
    assert.equal(command, '', `${id}: a waiver runs nothing`);
    for (const path of covers.split(',')) assert.ok(existsSync(join(ROOT, path)), `${id}: ${path} is not in the repository`);
  }
});
