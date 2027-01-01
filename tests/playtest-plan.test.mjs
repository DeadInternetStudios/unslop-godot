import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { lib } from './helpers.mjs';

const { parseArgs } = await lib('cli/args.mjs');
const { SPECS } = await lib('cli/specs.mjs');
const { parsePlaytestPlan } = await lib('engine/playtest-plan.mjs');

const parse = (...argv) => parsePlaytestPlan(parseArgs(argv, SPECS.playtest).opts);

function planFile(t, contents) {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-playtest-plan-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'playtest plan.txt');
  writeFileSync(path, contents);
  return { dir, path };
}

test('playtest keeps repeated steps in order, preserving commas and equals signs', () => {
  assert.deepEqual(parse('project', '--step', 'click Play', '--step=see Hello, world = ready',
    '--step', 'press ui_accept', '--step', 'scene res://menu scene.tscn',
    '--step', 'paused false', '--step=wait 600'), [
    { verb: 'click', value: 'Play' },
    { verb: 'see', value: 'Hello, world = ready' },
    { verb: 'press', value: 'ui_accept' },
    { verb: 'scene', value: 'res://menu scene.tscn' },
    { verb: 'paused', value: 'false' },
    { verb: 'wait', value: '600' },
  ]);
  assert.deepEqual(parseArgs(['--files', 'a.gd,b.gd'], SPECS.scan).opts.files, ['a.gd', 'b.gd']);
});

test('inspection takes no steps, and a plan path and inline steps are mutually exclusive', () => {
  assert.deepEqual(parse('--json'), []);
  assert.throws(() => parse('--plan', 'missing.txt', '--step', 'click Play'), /either --plan or --step/);
  assert.throws(() => parse('--plan=one.txt', '--plan', 'two.txt'), /--plan can only be used once/);
  assert.throws(() => parse('--step='), /--step needs a value/);
});

test('UTF-8 plans use the current folder and skip blank and comment lines', (t) => {
  const { path } = planFile(t, '\uFEFF  # Start the game\r\n\r\n click /root/Main/Play\r\n'
    + '\tsee Prêt, joueur #1\r\n    \r\npaused true\r\nwait 1\r\n');
  assert.deepEqual(parse('--plan', relative(process.cwd(), path)), [
    { verb: 'click', value: '/root/Main/Play' },
    { verb: 'see', value: 'Prêt, joueur #1' },
    { verb: 'paused', value: 'true' },
    { verb: 'wait', value: '1' },
  ]);
});

test('plan errors name the source line and require a regular, nonempty UTF-8 plan', (t) => {
  const { dir, path } = planFile(t, '# comment\n\nwait 0\n');
  assert.throws(() => parse('--plan', path), /--plan .* line 3 .*1 to 600/);
  assert.throws(() => parse('--plan', dir), /regular file/);
  assert.throws(() => parse('--plan', join(dir, 'missing.txt')), /could not be read \(ENOENT\)/);
  writeFileSync(path, '  # comment\n\n');
  assert.throws(() => parse('--plan', path), /at least one step/);
  writeFileSync(path, Buffer.from([0xC0, 0xAF]));
  assert.throws(() => parse('--plan', path), /must contain UTF-8 text/);
});

test('plan limits count bytes for the file and JavaScript string length for a step', (t) => {
  const exact = `#${'é'.repeat(32763)}\r\nwait 1\n`;
  assert.equal(Buffer.byteLength(exact), 64 * 1024);
  const { path } = planFile(t, exact);
  assert.deepEqual(parse('--plan', path), [{ verb: 'wait', value: '1' }]);
  writeFileSync(path, `${exact}\n`);
  assert.throws(() => parse('--plan', path), /exceeds 64 KiB/);

  const limit = `see ${'🍃'.repeat(254)}`;
  assert.equal(parse('--step', limit)[0].value.length, 508);
  assert.throws(() => parse('--step', `${limit}a`), /exceeds 512 characters/);
  const steps = Array.from({ length: 64 }, () => 'wait 1');
  assert.equal(parsePlaytestPlan({ step: steps }).length, 64);
  assert.throws(() => parsePlaytestPlan({ step: [...steps, 'wait 1'] }), /at most 64 steps/);
});

test('steps reject unknown verbs, malformed values and control characters', () => {
  for (const [step, error] of [
    ['exec preload("res://main.gd")', /unknown verb "exec"/],
    ['see', /needs a value after see/],
    ['click Play\tNow', /control character/],
    ['click Play\n', /control character/],
    ['see Hello\u0085world', /control character/],
    ['paused True', /true or false/],
    ['paused 0', /true or false/],
    ['wait 1.5', /whole number/],
    ['wait 6e2', /whole number/],
    ['wait 601', /1 to 600/],
    ['scene menu.tscn', /res:\/\/ path/],
    ['scene res://menu.gd', /scene in the project/],
    ['scene res://../other.tscn', /scene in the project/],
  ]) {
    assert.throws(() => parse('--step', step), error, step);
  }
});
