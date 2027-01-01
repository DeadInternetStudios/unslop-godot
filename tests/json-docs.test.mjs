// docs/json.md is a promise about every document `--json` prints. These tests run the commands and
// hold the tables of that file to what comes out: a field in the table that no command prints, a
// field a command prints that the table lacks, and a field name that is not snake_case all fail.
// The engine replies are stand-ins. Nothing here starts Godot.

import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fakeProbeEngine } from './fake-probe.mjs';
import { fakeGodot, FIXTURES, lib, ROOT, runCli } from './helpers.mjs';

const posix = process.platform !== 'win32';
const scratch = mkdtempSync(join(tmpdir(), 'unslop-json-docs-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
process.env.UNSLOP_NO_STATE = '1';
for (const key of ['UNSLOP_GODOT', 'GODOT_BIN', 'GODOT', 'GODOT4']) delete process.env[key];

const markdown = readFileSync(join(ROOT, 'docs', 'json.md'), 'utf8');

/** Heading → the field names in the first column of the tables under it. */
function tables(text) {
  const out = new Map();
  let heading = null;
  for (const line of text.split('\n')) {
    const h = line.match(/^#{2,3} (.+)$/);
    if (h) { heading = h[1]; continue; }
    const row = line.match(/^\| `([a-z0-9_]+)` \|/);
    if (row && heading) out.set(heading, [...(out.get(heading) ?? []), row[1]]);
  }
  return out;
}
const documented = tables(markdown);

const keysOf = (objects) => [...new Set(objects.filter((o) => o && typeof o === 'object').flatMap((o) => Object.keys(o)))].sort();

/** The table under `heading` against the fields of `objects`, both ways. */
function matches(heading, objects) {
  const want = documented.get(heading);
  assert.ok(want, `docs/json.md has no table under "${heading}"`);
  assert.equal(new Set(want).size, want.length, `"${heading}" lists a field twice`);
  const got = keysOf(objects);
  assert.ok(objects.filter(Boolean).length > 0, `no sample for "${heading}"`);
  assert.deepEqual({ missing: want.filter((k) => !got.includes(k)).sort(), extra: got.filter((k) => !want.includes(k)).sort() }, { missing: [], extra: [] }, `"${heading}": a documented field no command printed, and a printed field that is not documented`);
}

function project(files, root = mkdtempSync(join(scratch, 'p-'))) {
  const all = { 'project.godot': 'config_version=5\n\n[application]\nconfig/name="Demo"\nconfig/features=PackedStringArray("4.3")\n', ...files };
  for (const [rel, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}

const json = async (argv, cwd) => {
  const r = await runCli(argv, { cwd });
  try { return JSON.parse(r.out); } catch { throw new Error(`${argv.join(' ')} did not print JSON: ${(r.out + r.err).slice(0, 200)}`); }
};

// ---------------------------------------------------------------------------
// the documents

const demo = join(scratch, 'demo');
cpSync(join(ROOT, 'examples', 'slop-arena'), demo, { recursive: true });
const scan = await json(['scan', '--json'], demo);
const upgrade = await json(['upgrade', '--to', '4.8', '--json'], demo);
const report = await json(['report', '--json', '--keep'], demo);
const fixDry = await json(['fix', '--dry-run', '--json'], demo);

const configured = project({
  '.unslop.toml': 'ignore = ["K001"]\npaths_exclude = ["old/**"]\n',
  'a.gd': 'extends KinematicBody2D # unslop:ignore V001\n\n# unslop:ignore D001\nvar x = 1\n',
  'old/b.gd': 'extends Node\n',
});
const scanConfigured = await json(['scan', '--json'], configured);

// Exercise the real check command and its engine parser on every OS, including
// Windows where the shell executable used by the integration test cannot run.
const checkRoot = project({ 'a.gd': 'extends Node\nvar x = 1\n' });
const engineOutput = 'SCRIPT ERROR: Parse Error: a message nothing explains.\n          at: GDScript::reload (res://a.gd:2)\n@@UNSLOP_UNLOADED@@ res://a.gd\n';
const { check: checkCommand } = await lib('cli/commands/check.mjs');
const { parseOracleOutput } = await lib('engine/oracle.mjs');
let checkOutput = '';
const status = await checkCommand([checkRoot, '--json'], {
  findBinaries: () => [{ path: join(scratch, 'godot'), version: '4.2.2', channel: 'stable' }],
  ask: async () => parseOracleOutput(`@@UNSLOP_FILE@@ res://a.gd\n${engineOutput}@@UNSLOP_DONE@@\n`),
  out: (chunk) => { checkOutput += chunk; },
});
assert.equal(status, 1, 'the engine reported an error');
const check = JSON.parse(checkOutput);
let comparison = null;
let probe = null;
let version = null;
let versionSkipped = null;
if (posix) {
  const bin = mkdtempSync(join(scratch, 'bin-'));
  const godot = fakeGodot(bin, { output: engineOutput });
  const external = await json(['check', checkRoot, '--binary', godot, '--json']);
  assert.deepEqual(external.findings, check.findings);
  assert.deepEqual(external.engine, check.engine);
  version = await json(['version', '--json', '--binary', godot], demo);
  versionSkipped = await json(['version', '--json', '--binary', join(scratch, 'no-such-godot')], demo);

  const { compareEngines } = await lib('engine/upgrade.mjs');
  const { openProject } = await lib('project/project.mjs');
  const root = project({ 'project.godot': 'config_version=5\n[autoload]\nGame="*res://a.gd"\n', 'a.gd': 'extends Node\n' });
  const binaries = ['4.7.2', '4.8'].map((version) => ({
    path: fakeGodot(mkdtempSync(join(scratch, 'engine-')), {
      version: version + '.stable.official.abc',
      output: 'SCRIPT ERROR: Compile Error: Identifier not found: Game\n          at: GDScript::reload (res://a.gd:2)\n@@UNSLOP_UNLOADED@@ res://a.gd\n',
    }),
    version, channel: 'stable',
  }));
  comparison = await compareEngines(binaries.map(({ version }) => ({ project: openProject(root, { godot: version }) })), { binaries });

  const probeBin = mkdtempSync(join(scratch, 'probe-'));
  const engine = fakeProbeEngine(probeBin);
  Object.assign(process.env, engine.env);
  try {
    const lab = join(scratch, 'lab');
    cpSync(join(FIXTURES, 'probe', 'lab'), lab, { recursive: true });
    probe = await json(['probe', lab, '--binary', engine.path, '--json']);
  } finally {
    for (const key of Object.keys(engine.env)) delete process.env[key];
  }
}

const doctor = await json(['doctor', '--json'], demo);
const init = await json(['init', demo, '--dry-run', '--json']);

const { capture } = await lib('mcp/tools.mjs');
const { newGame } = await lib('cli/commands/new.mjs');
const newSource = project({ LICENSE: 'starter license\n' });
const newOutput = await capture(() => newGame([join(scratch, 'new starter'), '--dry-run', '--json'], { source: newSource }));
assert.equal(newOutput.code, 0, newOutput.err);
assert.equal(newOutput.err, '');
const newStarter = JSON.parse(newOutput.out);

const { playtest: playtestCommand } = await lib('cli/commands/playtest.mjs');
const { playtestProject } = await lib('engine/playtest.mjs');
const playtestRoot = project({ 'menu.tscn': '[gd_scene format=3]\n\n[node name="Menu" type="Control"]\n' });
const playtestOutput = await capture(() => playtestCommand([playtestRoot, '--scene', 'menu.tscn', '--step', 'see Ready', '--json'], {
  findBinaries: () => [{ path: join(scratch, 'godot'), version: '4.3', channel: 'stable' }],
  play: (project, options) => playtestProject(project, {
    ...options,
    run: async (_bin, _args, { env }) => {
      if (env.UNSLOP_RESULT) writeFileSync(env.UNSLOP_RESULT, JSON.stringify({
        steps: [{ step: 'see Ready', ok: true, detail: '/root/Menu/Ready', frame: 2 }],
        screen: { scene: 'res://menu.tscn', paused: false, omitted: 0, controls: [
          { type: 'Label', path: '/root/Menu/Ready', text: 'Ready', disabled: false },
        ] },
      }));
      return { code: 0, out: env.UNSLOP_RESULT ? engineOutput : '', timedOut: false, crashed: false, refused: false };
    },
  }),
}));
assert.equal(playtestOutput.code, 1, playtestOutput.err);
assert.equal(playtestOutput.err, '');
const playtest = JSON.parse(playtestOutput.out);

const lookups = [];
for (const name of ['Node2D', 'move_and_slide', 'Node2D.position', 'OS.window_size', 'KinematicBody2D', '@export', 'PI', 'nothing_by_this_name', 'yield']) lookups.push(await json(['lookup', name, '--json'], demo));
const explain = await json(['explain', 'V013', '--json']);
const SAID = [
  'ERROR: Node not found: "Label" (relative to "/root/Main").',
  '   at: get_node (scene/main/node.cpp:1625)',
  '   GDScript backtrace (most recent call first):',
  '       [0] _ready (res://player.gd:6)',
  '',
  "SCRIPT ERROR: Invalid assignment of property or key 'text' with value of type 'String' on a base object of type 'null instance'.",
  '          at: _ready (res://player.gd:7)',
  '',
  'WARNING: something nothing explains',
  '   at: _ready (res://player.gd:9)',
].join('\n');
const explainMessage = await json(['explain', SAID, '--godot', '4.3', '--json'], project({ 'player.gd': 'extends Node\n\nvar a\nvar b\nvar c\nvar label = $Label\nfunc _ready():\n\tlabel.text = "x"\n' }));
const rules = await json(['rules', '--json', '--all']);
const facts = await json(['facts', '--json'], demo);

// fix: the three results a dry run on the demo does not make
const { applyFixes } = await lib('fix/apply.mjs');
const { fixJson } = await lib('cli/commands/fix.mjs');
const OLD = 'extends KinematicBody2D\n';
const fixed = (files, options) => {
  const root = project(files);
  return fixJson(applyFixes(root, options));
};
const fixRefused = fixed({ 'a.gd': OLD }, {});
const fixReverted = fixed({ 'a.gd': OLD, 'b.gd': OLD }, { allowDirty: true, verifyHook: () => ['a.gd'] });
const odd = project({ 'a.gd': OLD });
writeFileSync(join(odd, 'latin.gd'), Buffer.concat([Buffer.from(OLD), Buffer.from([0xe9, 0xe8]), Buffer.from('\n')]));
const fixSkipped = fixJson(applyFixes(odd, { allowDirty: true }));

// ---------------------------------------------------------------------------
// the tables

test('docs/json.md has the sections the tests below look for, and every table row is a field name', () => {
  assert.ok(documented.size >= 50, `${documented.size} tables`);
  for (const [heading, names] of documented) assert.ok(names.length > 0, heading);
});

test('the envelope, and what each command adds to it', () => {
  const extras = { scan: ['internal_errors', 'unused_suppressions'], report: ['report'], check: ['engine'], probe: ['probe'], playtest: ['playtest'] };
  const docs = { scan, report, check, probe, playtest };
  for (const [name, doc] of Object.entries(docs)) {
    if (!doc) continue;
    const own = Object.fromEntries(Object.entries(doc).filter(([k]) => !extras[name].includes(k)));
    matches('The envelope', [own]);
    for (const extra of extras[name]) assert.ok(extra in doc, `${name} prints ${extra}`);
  }
  for (const extra of Object.values(extras).flat()) assert.match(markdown, new RegExp(`\`${extra}\``), `docs/json.md names ${extra}`);
  assert.equal(scan.schema, 1);
});

test('target, binary, counts, stats and suppressed', () => {
  matches('target', [scan.target, scanConfigured.target, playtest.target]);
  matches('counts', [scan.counts, playtest.counts]);
  matches('stats', [scan.stats, scanConfigured.stats]);
  matches('stats config', [scanConfigured.stats.config]);
  matches('suppressed', scanConfigured.suppressed);
  matches('unused suppressions', scanConfigured.unused_suppressions);
  matches('binary', [check.binary, probe?.binary, playtest.binary]);
});

test('upgrade, both endpoints, the two types of changes and engine coverage', () => {
  matches('upgrade', [upgrade]);
  matches('upgrade endpoint', [upgrade.from, upgrade.to]);
  matches('upgrade changes', [upgrade.static]);
  matches('stats', [upgrade.stats]);
  if (posix) {
    matches('upgrade engine', [comparison]);
    matches('upgrade run', [comparison.from, comparison.to]);
    matches('upgrade suppressed', comparison.from.suppressed);
  }
});

test('a finding, its fix and an edit', () => {
  const findings = [...scan.findings, ...scanConfigured.findings, ...check.findings];
  matches('A finding', findings);
  matches('The fix of a finding', findings.map((f) => f.fix).filter(Boolean));
  matches('An edit', findings.flatMap((f) => f.fix?.edits ?? []));
});

test('check: engine', () => {
  matches('check: engine', [check.engine]);
  matches('engine files', [check.engine.files]);
  assert.ok(check.findings.some((f) => f.source === 'engine' && 'explained_by' in f), 'a finding the engine made carries explained_by');
});

test('probe and the parts of it', { skip: !posix }, () => {
  const p = probe.probe;
  matches('probe: probe', [p]);
  matches('probe input', [p.input]);
  matches('probe run', p.runs);
  matches('probe node', p.nodes);
  const comparisons = p.nodes.flatMap((n) => [n.frame_rate, n.physics_rate]).filter(Boolean);
  matches('probe comparison', comparisons);
  matches('probe side', comparisons.flatMap((c) => [c.a, c.b]));
  matches('probe suspect', [...p.nodes.flatMap((n) => n.suspects), ...p.populations.flatMap((x) => x.suspects)]);
  matches('probe population', p.populations);
  matches('probe population side', p.populations.flatMap((x) => [x.a, x.b]));
  matches('probe summary', [p.summary]);
  matches('probe control', [p.control]);
});

test('playtest and the parts of it', () => {
  const run = playtest.playtest;
  matches('playtest', [run]);
  matches('playtest step', run.steps);
  matches('playtest screen', [run.screen]);
  matches('playtest control', run.screen.controls);
  matches('playtest engine error', run.engine_errors);
});

test('new', () => {
  matches('new', [newStarter]);
  assert.equal(newStarter.template, 'raincut');
});

test('report', () => {
  matches('report: report', [report.report]);
  matches('report entry', [...report.report.safe_fixes, ...report.report.review_fixes, ...report.report.needs_you, ...report.report.advisories]);
});

test('fix', () => {
  matches('fix', [fixDry, fixRefused, fixReverted, fixSkipped]);
  matches('fix refused', [fixRefused.refused]);
  matches('fix applied', fixDry.applied);
  matches('fix uncovered', fixDry.uncovered);
  matches('fix reverted', fixReverted.reverted);
  matches('fix skipped', fixSkipped.skipped);
  assert.equal(fixRefused.refused.code, 'no-git');
});

test('version, doctor and init', { skip: !posix }, () => {
  matches('version', [version, versionSkipped]);
  matches('version facts', [version.facts]);
  matches('version project', [version.project]);
  matches('version binary', [...version.binaries, version.chosen]);
  matches('version skipped', versionSkipped.skipped);
  matches('doctor', [doctor]);
  matches('doctor check', doctor.checks);
  matches('init', [init]);
  matches('init action', init.actions);
});

test('lookup', () => {
  matches('lookup', lookups);
  matches('lookup removed from', lookups.map((l) => l.removed_from).filter(Boolean));
  assert.equal(lookups.find((l) => l.query === 'nothing_by_this_name').found, false);
});

test('explain, rules and facts', () => {
  matches('explain', [explain]);
  matches('explain example', [explain.example]);
  matches('explain fix', [explain.example.fix]);
  matches('explain message', [explainMessage]);
  matches('explain message entry', explainMessage.messages);
  matches('explain message where', [...explainMessage.messages.map((m) => m.where), ...explainMessage.unmatched.map((u) => u.where)]);
  matches('explain message rule', explainMessage.messages.flatMap((m) => m.rules));
  matches('explain message follows', explainMessage.messages.map((m) => m.follows));
  matches('explain message unmatched', explainMessage.unmatched);
  assert.ok(explainMessage.messages.some((m) => m.code), 'a message with the line of code the project has');
  matches('rules', [rules]);
  matches('rules counts', [rules.counts]);
  matches('rules entry', rules.rules);
  matches('facts', [facts]);
  matches('facts facts', [facts.facts]);
  matches('facts version', facts.facts.versions);
});

test('what the hook prints is the host\'s format, as the file says', async () => {
  const { answer } = await lib('hooks/payload.mjs');
  assert.deepEqual(JSON.parse(answer('cursor', 'post-edit', 'x').out), { additional_context: 'x' });
  assert.equal(answer('cursor', 'session-start', '').out, '{}\n');
  assert.deepEqual({ ...answer('claude', 'post-edit', 'x'), out: null }, { out: null, err: 'x\n', code: 2 });
  assert.deepEqual(answer('claude', 'session-start', 'x'), { out: 'x\n', err: '', code: 0 });
  assert.deepEqual(answer('claude', 'post-edit', ''), { out: '', err: '', code: 0 });
  assert.match(markdown, /`\{"additional_context": "…"\}`/);
  assert.match(markdown, /exit code is 2/);
});

// ---------------------------------------------------------------------------
// the spelling of every field

const camel = /^[a-z][a-z0-9]*[A-Z]/;
function misspelt(value, path, out = []) {
  if (Array.isArray(value)) value.forEach((v, i) => misspelt(v, `${path}[${i}]`, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (camel.test(k) || /[- ]/.test(k)) out.push(`${path}.${k}`);
      misspelt(v, `${path}.${k}`, out);
    }
  }
  return out;
}

test('every field of every document is snake_case', () => {
  const docs = { scan, upgrade, comparison, report, fixDry, fixRefused, fixReverted, fixSkipped, scanConfigured, doctor, init, newStarter, explain, explainMessage, rules, facts, lookups, check, probe, playtest, version };
  const bad = Object.entries(docs).flatMap(([name, doc]) => (doc ? misspelt(doc, name) : []));
  assert.deepEqual(bad, []);
});

test('the data a rule attaches to a finding is snake_case for every rule that ships a fixture', async () => {
  const { openProject } = await lib('project/project.mjs');
  const { scanProject } = await lib('engine/scan.mjs');
  const { findingJson } = await lib('schema.mjs');
  await lib('rules/index.mjs');
  const result = scanProject(openProject(join(FIXTURES, 'rules'), { loose: true }));
  const withData = result.findings.map(findingJson).filter((f) => f.version_context);
  assert.ok(withData.length >= 40, `${withData.length} findings carry rule data`);
  assert.deepEqual(withData.flatMap((f) => misspelt(f.version_context, `${f.rule}.version_context`)), []);
});
