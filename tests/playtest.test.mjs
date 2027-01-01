import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { lib, withState } from './helpers.mjs';

const { playtest } = await lib('cli/commands/playtest.mjs');
const { playtestProject } = await lib('engine/playtest.mjs');
const { capture } = await lib('mcp/tools.mjs');
const { openProject } = await lib('project/project.mjs');

const MAIN = 'res://scenes/Start Screen.tscn';
const OTHER = 'res://scenes/Game Screen.tscn';
const MAIN_UID = 'uid://bplaytest';
const PROJECT = `config_version=5\n\n[application]\nconfig/name="Offline Playtest"\nconfig/features=PackedStringArray("4.3")\nrun/main_scene="${MAIN_UID}"\n`;
const OVERRIDE = '[display]\n\nwindow/size/viewport_width=720\n';
const STATE = '{"notes":["existing session"]}\n';
const ENGINE = { path: join('engine builds', 'godot'), version: '4.3.2', channel: 'stable' };
const SCREEN = {
  scene: MAIN, paused: false, omitted: 0,
  controls: [{ path: '/root/Menu/Play', type: 'Button', text: 'Play', disabled: false }],
};
const CLICK = { step: 'click Play', ok: true, detail: '/root/Menu/Play emitted pressed', frame: 4 };
const SEE = { step: 'see Prêt, joueur', ok: true, detail: '/root/Game/Ready', frame: 5 };
const SCRIPT_ERROR = 'SCRIPT ERROR: Invalid call.\n          at: _ready (res://main.gd:2)\n';
const NATIVE_ERROR = 'ERROR: Resource load failed.\n   at: load (core/io/resource_loader.cpp:418)\n';

function fixture(t, changes = {}) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'unslop-playtest-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'Game with spaces');
  const files = {
    'project.godot': PROJECT,
    'scenes/Start Screen.tscn': `[gd_scene format=3 uid="${MAIN_UID}"]\n\n[node name="Menu" type="Control"]\n`,
    'scenes/Game Screen.tscn': '[gd_scene format=3]\n\n[node name="Game" type="Control"]\n',
    'main.gd': 'extends KinematicBody2D\n',
    'override.cfg': OVERRIDE,
    '.godot/cache': 'local cache',
    '.unslop/state.json': STATE,
    ...changes,
  };
  for (const [name, content] of Object.entries(files)) {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  return { dir, root, files };
}

const exited = (options = {}) => ({ code: 0, out: '', timedOut: false, crashed: false, refused: false, ...options });

function command(root, args, run, findBinaries = () => [ENGINE]) {
  return capture(() => playtest([root, ...args], {
    findBinaries,
    play: (project, options) => playtestProject(project, { ...options, run }),
  }));
}

test('playtest resolves a UID main scene and an explicit engine, then imports and plays on a temporary copy', async (t) => {
  const { root, files } = fixture(t, { '.unslop.toml': 'godot_path = "configured-engine"\n' });
  const older = { path: join('other engine', 'godot'), version: '4.2.2', channel: 'stable' };
  const recorded = { steps: [CLICK, SEE], screen: { ...SCREEN, scene: OTHER, controls: [] } };
  const projectFiles = readdirSync(root, { recursive: true }).sort();
  const calls = [];
  const reply = await withState(() => command(root, [
    '--json', '--binary', older.path, '--timeout', '5.25', '--step', CLICK.step, `--step=${SEE.step}`,
  ], async (bin, args, { cwd, env, timeoutMs }) => {
    calls.push({ cwd, phase: env.UNSLOP_RESULT ? 'play' : 'import' });
    assert.equal(bin, resolve(older.path));
    assert.equal(timeoutMs, 5250);
    assert.notEqual(cwd, root);
    assert.deepEqual(args.slice(0, 2), ['--path', cwd]);
    const driver = join(cwd, 'unslop_playtest_driver.gd');
    if (!env.UNSLOP_RESULT) {
      assert.deepEqual(args.slice(2), ['--import']);
      assert.equal(readFileSync(join(cwd, 'project.godot'), 'utf8'), PROJECT);
      assert.equal(existsSync(join(cwd, '.godot')), false);
      assert.equal(existsSync(join(cwd, '.unslop')), false);
      assert.equal(existsSync(driver), false);
      writeFileSync(join(cwd, 'main.gd.uid'), 'uid://sandboxonly\n');
    } else {
      const [fpsFlag, fps, quitFlag, budget, scene] = args.slice(2);
      assert.deepEqual([fpsFlag, fps, quitFlag, scene], ['--fixed-fps', '60', '--quit-after', MAIN]);
      assert.ok(Number(budget) > 0);
      assert.equal(existsSync(driver), true);
      const override = readFileSync(join(cwd, 'override.cfg'), 'utf8');
      assert.ok(override.startsWith(OVERRIDE));
      assert.match(override, /\[autoload\]\nUnslopPlaytest="\*res:\/\/unslop_playtest_driver\.gd"/);
      assert.equal(dirname(env.UNSLOP_STEPS), dirname(cwd));
      assert.equal(dirname(env.UNSLOP_RESULT), dirname(cwd));
      assert.deepEqual(JSON.parse(readFileSync(env.UNSLOP_STEPS, 'utf8')), [
        { verb: 'click', value: 'Play' }, { verb: 'see', value: 'Prêt, joueur' },
      ]);
      writeFileSync(env.UNSLOP_RESULT, JSON.stringify(recorded));
    }
    return exited();
  }, ({ explicit, search }) => {
    assert.equal(explicit, older.path);
    assert.equal(search, false);
    return [ENGINE, older];
  }));

  assert.equal(reply.code, 0, reply.err);
  assert.equal(reply.err, '');
  const doc = JSON.parse(reply.out);
  assert.equal(doc.project, root);
  assert.deepEqual(doc.target, { godot: '4.3', source: 'project.godot', inferred: false, known: true });
  assert.deepEqual(doc.binary, { path: resolve(older.path), version: '4.2.2', status: 'stable', relation: 'older' });
  assert.equal(doc.verification, 'unverified');
  assert.equal(doc.stats, null);
  assert.deepEqual(doc.counts, { error: 0, warning: 0, advisory: 0, unreadable: 0 });
  assert.deepEqual(doc.findings, []);
  assert.deepEqual(doc.suppressed, []);
  assert.ok(Number.isInteger(doc.timing_ms) && doc.timing_ms >= 0);
  assert.deepEqual(doc.playtest, {
    outcome: 'pass', scene: MAIN, requested: 2, ...recorded, engine_errors: [],
    notes: ['Godot 4.2.2 is older than the project target 4.3. Check again on the target engine.'],
    timed_out: false, crashed: false,
  });
  assert.deepEqual(calls.map(({ phase }) => phase), ['import', 'play']);
  assert.equal(calls[0].cwd, calls[1].cwd);
  assert.equal(existsSync(dirname(calls[0].cwd)), false);
  for (const [name, contents] of Object.entries(files)) assert.equal(readFileSync(join(root, name), 'utf8'), contents, name);
  assert.deepEqual(readdirSync(root, { recursive: true }).sort(), projectFiles);
});

test('playtest inspects the chosen scene with zero steps and shows visible controls in text mode', async (t) => {
  const { root } = fixture(t);
  const args = ['--scene', './scenes/Game Screen.tscn'];
  const controls = Array.from({ length: 24 }, (_, i) => ({ ...SCREEN.controls[0], path: `/root/Menu/Button${i + 1}` }));
  const screen = { ...SCREEN, scene: OTHER, paused: true, controls, omitted: 2 };
  const run = async (_bin, args, { env }) => {
    if (env.UNSLOP_RESULT) {
      assert.equal(args.at(-1), OTHER);
      assert.deepEqual(JSON.parse(readFileSync(env.UNSLOP_STEPS, 'utf8')), []);
      const observed = controls.map((control) => ({ ...control, driverOnly: true }));
      writeFileSync(env.UNSLOP_RESULT, JSON.stringify({ steps: [], screen: { ...screen, controls: observed } }));
    }
    return exited();
  };
  const json = await command(root, [...args, '--json'], run);
  assert.equal(json.code, 0, json.err);
  assert.deepEqual(JSON.parse(json.out).playtest, {
    outcome: 'inspect', scene: OTHER, requested: 0, steps: [], screen, engine_errors: [], notes: [], timed_out: false, crashed: false,
  });
  const text = await command(root, args, run);
  assert.equal(text.code, 0, text.err);
  assert.match(text.out, /Scene  res:\/\/scenes\/Game Screen\.tscn · paused/);
  assert.match(text.out, /Button "Play"  \/root\/Menu\/Button1/);
  assert.match(text.out, /…and 2 more controls\./);
  assert.match(text.out, /Inspected only\./);
});

test('playtest reports the first failed step and accepts the matching partial result', async (t) => {
  const { root } = fixture(t);
  const failure = { ...SEE, ok: false, detail: 'No match after 180 frames.', frame: 184 };
  const result = await command(root, ['--json', '--step', CLICK.step, '--step', SEE.step, '--step', 'wait 1'],
    async (_bin, _args, { env }) => {
      if (env.UNSLOP_RESULT) writeFileSync(env.UNSLOP_RESULT, JSON.stringify({ steps: [CLICK, failure], screen: SCREEN }));
      return exited();
    });
  assert.equal(result.code, 1, result.err);
  const report = JSON.parse(result.out).playtest;
  assert.equal(report.outcome, 'fail');
  assert.equal(report.requested, 3);
  assert.deepEqual(report.steps, [CLICK, failure]);
  assert.deepEqual(report.screen, SCREEN);
});

test('playtest fails after successful steps when import or play reports engine errors', async (t) => {
  const { root } = fixture(t);
  const reply = await command(root, ['--json', '--step', CLICK.step], async (_bin, _args, { env }) => {
    if (!env.UNSLOP_RESULT) return exited({ out: SCRIPT_ERROR });
    writeFileSync(env.UNSLOP_RESULT, JSON.stringify({ steps: [CLICK], screen: SCREEN }));
    return exited({ out: SCRIPT_ERROR + NATIVE_ERROR });
  });
  assert.equal(reply.code, 1, reply.err);
  const doc = JSON.parse(reply.out);
  assert.deepEqual(doc.findings, []);
  assert.equal(doc.playtest.outcome, 'fail');
  assert.deepEqual(doc.playtest.steps, [CLICK]);
  assert.deepEqual(doc.playtest.engine_errors, [
    { message: 'Invalid call.', at: '_ready (res://main.gd:2)', file: 'res://main.gd', line: 2 },
    { message: 'Resource load failed.', at: 'load (core/io/resource_loader.cpp:418)', file: null, line: null },
  ]);
});

test('playtest catches multiline and truncated errors and keeps engine shutdown noise separate', async (t) => {
  const { root } = fixture(t);
  const reply = await command(root, ['--json'], async (_bin, _args, { env }) => {
    if (!env.UNSLOP_RESULT) return exited();
    writeFileSync(env.UNSLOP_RESULT, JSON.stringify({ steps: [], screen: SCREEN }));
    return exited({ out: 'ERROR: could not play\r\nmissing resource\r\n   at: go (res://main.gd:9)\r\n'
      + 'ERROR: 1 resources still in use at exit.\n   at: clear (core/io/resource.cpp:817)\nSCRIPT ERROR: Failed.' });
  });
  assert.equal(reply.code, 1, reply.err);
  assert.deepEqual(JSON.parse(reply.out).playtest.engine_errors, [
    { message: 'could not play\nmissing resource', at: 'go (res://main.gd:9)', file: 'res://main.gd', line: 9 },
    { message: 'Failed.', at: '', file: null, line: null },
  ]);
});

test('playtest follows the project override, supports .scn files and respects an explicit scene', async (t) => {
  const alternate = 'res://opening.scn';
  const change = `[application]\nrun/main_scene="${alternate}"\n`;
  const { root } = fixture(t, { 'override.cfg': change, 'opening.scn': Buffer.from([82, 83, 82, 67]) });
  for (const [args, expected] of [[[], alternate], [['--scene', OTHER], OTHER]]) {
    const reply = await command(root, ['--json', ...args], async (_bin, args, { env }) => {
      if (env.UNSLOP_RESULT) {
        assert.equal(args.at(-1), expected);
        writeFileSync(env.UNSLOP_RESULT, JSON.stringify({ steps: [], screen: { ...SCREEN, scene: expected } }));
      }
      return exited();
    });
    assert.equal(reply.code, 0, reply.err);
    assert.equal(JSON.parse(reply.out).playtest.scene, expected);
  }
});

test('playtest registers on the copy when project settings overrides are disabled', async (t) => {
  const base = PROJECT + 'config/disable_project_settings_override=true\n';
  const override = `[application]\nrun/main_scene="${OTHER}"\n`;
  const { root } = fixture(t, { 'project.godot': base, 'override.cfg': override });
  const reply = await command(root, ['--json'], async (_bin, args, { env, cwd }) => {
    if (env.UNSLOP_RESULT) {
      assert.equal(args.at(-1), MAIN);
      assert.equal(readFileSync(join(cwd, 'override.cfg'), 'utf8'), override);
      assert.match(readFileSync(join(cwd, 'project.godot'), 'utf8'), /UnslopPlaytest=/);
      writeFileSync(env.UNSLOP_RESULT, JSON.stringify({ steps: [], screen: SCREEN }));
    }
    return exited();
  });
  assert.equal(reply.code, 0, reply.err);
  assert.equal(readFileSync(join(root, 'project.godot'), 'utf8'), base);
});

test('playtest requires a well-formed result file with either every step or an explicit failure', async (t) => {
  const { root } = fixture(t);
  const good = { steps: [CLICK, SEE], screen: SCREEN };
  const cases = {
    'missing file with JSON on stdout': undefined,
    'truncated JSON': '{"steps":[',
    'shortened success list': { ...good, steps: [CLICK] },
    'wrong step order': { ...good, steps: [SEE, CLICK] },
    'success after a failure': { ...good, steps: [{ ...CLICK, ok: false }, SEE] },
    'invalid frame number': { ...good, steps: [{ ...CLICK, frame: 0.5 }, SEE] },
    'missing omitted count': { ...good, screen: { ...SCREEN, omitted: undefined } },
    'invalid omitted count': { ...good, screen: { ...SCREEN, omitted: -1 } },
    'missing disabled state': { ...good, screen: { ...SCREEN, controls: [{ ...SCREEN.controls[0], disabled: undefined }] } },
    'invalid disabled state': { ...good, screen: { ...SCREEN, controls: [{ ...SCREEN.controls[0], disabled: 0 }] } },
    'too many controls': { ...good, screen: { ...SCREEN, controls: new Array(25).fill(SCREEN.controls[0]) } },
  };
  for (const [name, value] of Object.entries(cases)) await t.test(name, async () => {
    const reply = await command(root, ['--json', '--step', CLICK.step, '--step', SEE.step], async (_bin, _args, { env }) => {
      if (!env.UNSLOP_RESULT) return exited();
      if (value !== undefined) writeFileSync(env.UNSLOP_RESULT, typeof value === 'string' ? value : JSON.stringify(value));
      return exited({ out: JSON.stringify(good) });
    });
    assert.equal(reply.code, 2, reply.err);
    assert.equal(reply.err, '');
    const run = JSON.parse(reply.out).playtest;
    assert.equal(run.outcome, 'incomplete');
    assert.equal(run.requested, 2);
    assert.deepEqual(run.steps, []);
    assert.equal(run.screen, null);
    assert.match(run.notes[0], /before the playtest finished/);
  });
});

test('playtest retains error notes and removes the working copy after interruption', async (t) => {
  const { root } = fixture(t);
  const cases = [
    { phase: 'import', stop: { code: null, timedOut: true }, note: /timed out during import after 60 seconds/ },
    { phase: 'play', stop: { code: 1, crashed: true, out: NATIVE_ERROR }, note: /crashed during play/ },
    { phase: 'import', stop: { code: -1, refused: true, out: 'The engine crashed earlier in this run.' }, note: /crashed earlier/ },
    { phase: 'import', stop: { code: 3, out: 'Could not load the project configuration.' }, note: /code 3 during import/ },
    { phase: 'play', stop: { code: 4, out: SCRIPT_ERROR }, note: /code 4 during play/ },
  ];
  for (const { phase, stop, note } of cases) await t.test(String(note), async () => {
    const calls = [];
    const reply = await command(root, ['--json'], async (_bin, _args, { cwd, env }) => {
      const current = env.UNSLOP_RESULT ? 'play' : 'import';
      calls.push({ current, cwd });
      if (env.UNSLOP_RESULT) writeFileSync(env.UNSLOP_RESULT, JSON.stringify({ steps: [], screen: SCREEN }));
      return exited(current === phase ? stop : {});
    });
    assert.equal(reply.code, 2, reply.err);
    assert.equal(reply.err, '');
    const run = JSON.parse(reply.out).playtest;
    assert.equal(run.outcome, 'incomplete');
    assert.equal(run.timed_out, stop.timedOut ?? false);
    assert.equal(run.crashed, stop.crashed ?? false);
    assert.deepEqual(run.steps, []);
    assert.equal(run.screen, null);
    assert.match(run.notes[0], note);
    if (stop.refused || stop.timedOut) assert.equal(run.notes.length, 1);
    if (stop.code === 3) assert.ok(run.notes.includes(stop.out));
    if (stop.out === SCRIPT_ERROR || stop.out === NATIVE_ERROR) assert.equal(run.engine_errors.length, 1);
    assert.deepEqual(calls.map(({ current }) => current), phase === 'import' ? ['import'] : ['import', 'play']);
    assert.equal(existsSync(dirname(calls[0].cwd)), false);
    assert.equal(readFileSync(join(root, '.unslop', 'state.json'), 'utf8'), STATE);
  });
});

test('playtest validates the plan, timeout, project, and scene before engine discovery', async (t) => {
  const { root, dir } = fixture(t);
  const old = fixture(t, { 'project.godot': 'config_version=4\n' }).root;
  const noMain = fixture(t, { 'project.godot': 'config_version=5\n' }).root;
  const never = () => assert.fail('invalid input reached engine discovery or playback');
  for (const [args, expected] of [
    [[root, '--step', 'wait 0'], /takes a whole number of frames/],
    [[root, '--timeout', '4.99'], /--timeout takes 5 to 600/],
    [[root, '--timeout', '601'], /--timeout takes 5 to 600/],
    [[root, '--timeout', 'NaN'], /--timeout takes 5 to 600/],
    [[root, '--project', root], /Give the game folder once/],
    [['--project', ''], /--project needs/],
    [[root, '--binary', ''], /--binary needs/],
    [[''], /Give the game folder/],
    [[join(dir, 'absent')], /is not a file or folder/],
    [[old], /needs a Godot 4 project/],
    [[noMain], /has no main scene/],
    [[root, '--scene', 'res://scenes/Missing.tscn'], /is not a scene of this project/],
  ]) await assert.rejects(playtest(args, { findBinaries: never, play: never }), expected);
});

test('playtest refuses an unavailable explicit binary when a different binary is discovered', async (t) => {
  const { root, dir } = fixture(t);
  const missing = join(dir, 'missing-godot');
  await assert.rejects(playtest([root, '--binary', missing], {
    findBinaries({ explicit, search, onSkip }) {
      assert.equal(search, false);
      onSkip(explicit, 'there is no file there');
      return [ENGINE];
    },
    play: () => assert.fail('a different binary started'),
  }), /No Godot 4 binary was found.*missing-godot, is not a file/);
});

test('playtest releases the copy after a driver setup conflict', async (t) => {
  const prior = '[autoload]\nUnslopPlaytest="*res://main.gd"\n';
  const { root } = fixture(t, { 'override.cfg': prior });
  const project = openProject(root);
  const sandboxes = [];
  await assert.rejects(playtestProject(project, {
    binary: ENGINE, scene: MAIN, plan: [], async run(_bin, args, { cwd }) {
      assert.ok(args.includes('--import'));
      sandboxes.push(dirname(cwd));
      return exited();
    },
  }), /already has an UnslopPlaytest autoload/);
  assert.equal(sandboxes.length, 1);
  assert.equal(existsSync(sandboxes[0]), false);
  assert.equal(readFileSync(join(root, 'override.cfg'), 'utf8'), prior);
});
