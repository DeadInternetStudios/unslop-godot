// `.unslop.toml` and the scan options that narrow or widen what a scan reports: --rules, --min-confidence, --all,
// --changed and --fail-on. A setting that does nothing without saying so is the thing these tests are about.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, test } from 'node:test';
import { git } from '../tools/lib/engine-source.mjs';
import { projectGodot, withProject } from './harness.mjs';
import { fakeGodot, lib, runCli } from './helpers.mjs';

for (const key of ['UNSLOP_GODOT', 'GODOT_BIN', 'GODOT', 'GODOT4']) delete process.env[key]; // this file runs in its own process: no engine but the ones it makes
await lib('rules/index.mjs');
const { globMatcher, parseToml, readUnslopConfig } = await lib('project/unslop-config.mjs');
const { scanProject } = await lib('engine/scan.mjs');
const { openProject } = await lib('project/project.mjs');
const { changedFiles } = await lib('fix/git.mjs');

const dirs = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true }); });

function temp(files, { feature = '4.3' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-config-'));
  dirs.push(root);
  for (const [rel, text] of Object.entries({ 'project.godot': projectGodot(feature, 'main.tscn'), 'main.tscn': '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n', ...files })) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}

const values = (text) => Object.fromEntries(Object.entries(parseToml(text)).map(([k, v]) => [k, v.value]));
const OLD = 'extends KinematicBody2D\n';
const SWAP = 'extends Node\n\n@onready var sfx: AudioStreamPlayer = $Sfx\n\n\nfunc play_sfx(sound: AudioStream) -> void:\n\tsfx.stream = sound\n\tsfx.play()\n';
const found = (root, options = {}) => scanProject(openProject(root, options.open ?? {}), options.scan ?? {});
const ids = (result) => result.findings.map((f) => `${f.file}:${f.id}`);

test('the config file reads the slice of TOML that it documents', () => {
  const v = values(`# a project's settings
target = "4.3"            # the version
strict = true
hook = 'off'
ignore = [
  "S006",   # a comment inside the list
  "V012",
]
paths_exclude = ["addons/**", "prototypes/**"]
godot_path = "/opt/godot/Godot_v4.3-stable_linux.x86_64"
min_confidence = "medium"
retries = 1_000
"quoted key" = "yes\\tno \\u0041"
`);
  assert.deepEqual(v, { target: '4.3', strict: true, hook: 'off', ignore: ['S006', 'V012'], paths_exclude: ['addons/**', 'prototypes/**'], godot_path: '/opt/godot/Godot_v4.3-stable_linux.x86_64', min_confidence: 'medium', retries: 1000, 'quoted key': 'yes\tno A' });
  assert.deepEqual(parseToml('ignore = []\n').ignore.value, []);
  assert.equal(parseToml('a = 1\n\n\nb = 2').b.line, 4, 'the line a value was on is kept for messages');
});

test('the config file refuses what it cannot read, and says which line', () => {
  const bad = (text, message) => assert.throws(() => parseToml(text), (e) => message.test(e.message) && e.message.startsWith('.unslop.toml line '), text);
  bad('ignore = ["a"\n', /line 2: an array is not closed/);
  bad('ignore = ["a" "b"]\n', /line 1: expected "," or "\]" in the array/);
  bad('\n[section]\nx = 1\n', /line 2: tables .* are not supported/);
  bad('x = { a = 1 }\n', /line 1: inline tables are not supported/);
  bad('x = "abc\n', /line 1: a string is not closed/);
  bad('x = 1\nx = 2\n', /line 2: x is set twice/);
  bad('x 1\n', /line 1: expected "=" after x/);
  bad('x = yes\n', /line 1: "yes" is not a string, a boolean, a number or an array\. Put text in quotes\./);
  bad('x =\n', /line 1: a value is missing after "="/);
  bad('x = [[1]]\n', /an array inside an array is not supported/);
  bad('x = "a\\qb"\n', /"\\q" is not an escape/);
  bad('x = """a"""\n', /multi-line strings are not supported/);
  bad('x = 1 2\n', /expected the end of the line after the value/);
  bad('= 1\n', /expected a key/);
});

test('a setting that does not exist, or a value that does not fit, is an error that says what to write', () => {
  const bad = (text, message) => {
    const root = temp({ '.unslop.toml': text });
    assert.throws(() => readUnslopConfig(root), (e) => message.test(e.message), text);
  };
  bad('ignored = ["S001"]\n', /line 1: "ignored" is not a setting\. Did you mean "ignore"\?/);
  bad('whatever = 1\n', /"whatever" is not a setting\. The settings are target, strict, hook, ignore, paths_exclude, godot_path, min_confidence, fail_on\./);
  bad('strict = "yes"\n', /line 1: strict takes true or false\./);
  bad('target = "four"\n', /line 1: target takes a Godot version in quotes, like "4\.3"\./);
  bad('target = 4.3\n', /"4\.3" is not a string, a boolean, a number or an array|target takes/);
  bad('hook = "maybe"\n', /hook takes "on" or "off"\./);
  bad('ignore = "S001"\n', /ignore takes a list of rule ids in quotes/);
  bad('min_confidence = "low"\n', /min_confidence takes one of "high", "medium", "context", "judgment"\./);
  bad('fail_on = "everything"\n', /fail_on takes one of "error", "warning", "advisory", "never"\./);
  const none = temp({});
  assert.equal(readUnslopConfig(none), null, 'no file, no config');
  const ok = temp({ '.unslop.toml': 'fail_on = "never"\n' });
  const config = readUnslopConfig(ok);
  assert.equal(config.failOn, 'never');
  assert.equal(config.hook, 'on', 'the hook is on unless the file says off');
  assert.deepEqual(config.ignore, []);
  assert.equal(config.excluded('addons/x.gd'), false);
});

test('a rule id in ignore has to name a rule, so a typo cannot pass for a setting that works', () => {
  const root = temp({ 'c.gd': OLD, '.unslop.toml': 'ignore = ["V00"]\n' });
  assert.throws(() => found(root), /\.unslop\.toml line 1: ignore names "V00", and no rule has that id\. Did you mean "V00\d"\?/);
  const patterns = temp({ 'c.gd': OLD, '.unslop.toml': 'ignore = ["V*", "D00?"]\n' });
  assert.deepEqual(ids(found(patterns)), [], 'patterns that match rules are fine');
});

test('paths_exclude globs: ** crosses folders, * and ? stay in one, no slash means any folder', () => {
  const m = (pattern, path) => globMatcher(pattern)(path);
  assert.ok(m('addons/**', 'addons/x/a.gd'));
  assert.ok(m('addons/**', 'addons/a.gd'));
  assert.ok(!m('addons/**', 'src/addons/a.gd'));
  assert.ok(m('prototypes/', 'prototypes/deep/er/a.gd'), 'a folder with a trailing slash');
  assert.ok(m('*.generated.gd', 'src/enemy.generated.gd'), 'no slash: the name, in any folder');
  assert.ok(!m('*.generated.gd', 'src/enemy.gd'));
  assert.ok(m('**/test_*.gd', 'a/b/test_x.gd'));
  assert.ok(m('**/test_*.gd', 'test_x.gd'));
  assert.ok(m('scripts/?.gd', 'scripts/a.gd'));
  assert.ok(!m('scripts/?.gd', 'scripts/ab.gd'));
  assert.ok(!m('scripts/*.gd', 'scripts/sub/a.gd'), '* does not cross a folder');
  assert.ok(m('res://old/**', 'old/a.gd'), 'a res:// path means the same as the plain one');
  assert.ok(m('./old/**', 'old/a.gd'));
  assert.ok(m('a+b/**', 'a+b/x.gd'), 'characters that mean something in a regular expression are plain here');
});

test('a scan leaves out what the config ignores and excludes, and --all sets that aside', () => {
  const root = temp({
    'c.gd': OLD,
    'prototypes/b.gd': OLD,
    'src/enemy.generated.gd': OLD,
    'swap.gd': SWAP,
    '.unslop.toml': 'ignore = ["G016"]\npaths_exclude = ["prototypes/**", "*.generated.gd"]\n',
  });
  const result = found(root);
  assert.deepEqual(ids(result), ['c.gd:V001']);
  assert.equal(result.stats.excluded, 2);
  assert.deepEqual(result.stats.config, { file: '.unslop.toml', ignore: ['G016'], paths_exclude: ['prototypes/**', '*.generated.gd'] });
  const all = found(root, { scan: { all: true } });
  assert.deepEqual(ids(all), ['c.gd:V001', 'prototypes/b.gd:V001', 'src/enemy.generated.gd:V001', 'swap.gd:G016']);
  assert.equal(all.stats.config, null);
  const named = found(root, { scan: { files: ['prototypes/b.gd'] } });
  assert.deepEqual(ids(named), ['prototypes/b.gd:V001'], 'a file that a person names is scanned even when its folder is left out');
});

test('an excluded folder is left out of scene rules too, and of findings that a rule reaches from a scene outside it', () => {
  const body = '[gd_scene format=3]\n\n[node name="Body" type="KinematicBody2D"]\n';
  const wired = '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://prototypes/p.gd" id="1_p"]\n\n[node name="Main" type="Button"]\nscript = ExtResource("1_p")\n\n[connection signal="pressed" from="." to="." method="_on_pressed"]\n';
  const root = temp({ 'prototypes/body.tscn': body, 'prototypes/p.gd': 'extends Button\n\nfunc _on_pressed(extra) -> void:\n\tprint(extra)\n', 'main.tscn': wired, '.unslop.toml': 'paths_exclude = ["prototypes/**"]\n' });
  const everything = found(root, { scan: { all: true } });
  assert.deepEqual(ids(everything), ['prototypes/body.tscn:V008', 'prototypes/p.gd:R016'], 'both are real findings without the config');
  const left = found(root);
  assert.deepEqual(ids(left), [], 'the scene is skipped, and the finding in the excluded script is dropped though the scene outside reaches it');
  assert.equal(left.stats.excluded, 2, 'a script and a scene');
});

test('the config can pick the Godot version, and --godot still wins', () => {
  const root = temp({ '.unslop.toml': 'target = "4.2"\n' });
  assert.deepEqual(openProject(root).target, { version: '4.2', source: 'unslop.toml' });
  assert.deepEqual(openProject(root, { godot: '4.4' }).target, { version: '4.4', source: 'flag' });
  const plain = temp({});
  assert.deepEqual(openProject(plain).target, { version: '4.3', source: 'project.godot' });
});

test('--min-confidence hides the findings that are less sure, says how many, and counts them after one rule replaces another', () => {
  const root = temp({ 'swap.gd': SWAP, 'c.gd': OLD });
  const all = found(root);
  assert.deepEqual(ids(all), ['c.gd:V001', 'swap.gd:G016']);
  const high = found(root, { scan: { minConfidence: 'high' } });
  assert.deepEqual(ids(high), ['c.gd:V001']);
  assert.equal(high.stats.hidden, 1);
  assert.equal(high.stats.minConfidence, 'high');
  assert.deepEqual(ids(found(root, { scan: { minConfidence: 'medium' } })), ['c.gd:V001', 'swap.gd:G016']);
  const fromConfig = temp({ 'swap.gd': SWAP, '.unslop.toml': 'min_confidence = "high"\n' });
  assert.equal(found(fromConfig).stats.hidden, 1, 'the config can set it');
  assert.equal(found(fromConfig, { scan: { all: true } }).stats.hidden, 0, '--all sets the config aside');
});

test('--rules means --only, --min-confidence takes a level it knows, and the footer says what was left out', async () => {
  const root = temp({ 'swap.gd': SWAP, 'c.gd': OLD, '.unslop.toml': 'ignore = ["T*"]\npaths_exclude = ["old/**"]\n', 'old/x.gd': OLD });
  const rules = await runCli(['scan', '--rules', 'G016', '--short', '--no-color'], { cwd: root });
  assert.equal(rules.out.trim().split('\n').length, 1);
  assert.match(rules.out, /^swap\.gd:7:2: warning G016 /);
  const only = await runCli(['scan', '--only', 'G016', '--short', '--no-color'], { cwd: root });
  assert.equal(only.out, rules.out);
  await assert.rejects(runCli(['scan', '--min-confidence', 'sure'], { cwd: root }), /--min-confidence takes high, medium, context or judgment, not "sure"\./);
  const hidden = await runCli(['scan', '--min-confidence', 'high', '--no-color'], { cwd: root });
  assert.match(hidden.out, /1 finding below "high" confidence is hidden\. --min-confidence judgment shows every one\./);
  assert.match(hidden.out, /\.unslop\.toml: ignoring T\*; leaving out old\/\*\* \(1 file\)\. --all sets this aside\./);
  assert.match(hidden.out, /Checking against Godot 4\.3 \(from project\.godot\)\./);
});

test('--fail-on picks what makes scan exit 1', async () => {
  const warns = temp({ 'swap.gd': SWAP });
  const errors = temp({ 'c.gd': OLD });
  const run = async (root, extra) => (await runCli(['scan', '--short', '--no-color', ...extra], { cwd: root })).code;
  assert.equal(await run(warns, []), 0, 'a warning does not fail by default');
  assert.equal(await run(warns, ['--fail-on', 'warning']), 1);
  assert.equal(await run(warns, ['--fail-on', 'advisory']), 1);
  assert.equal(await run(errors, []), 1);
  assert.equal(await run(errors, ['--fail-on', 'never']), 0);
  await assert.rejects(run(errors, ['--fail-on', 'fatal']), /--fail-on takes error, warning, advisory or never, not "fatal"\./);
  const config = temp({ 'swap.gd': SWAP, '.unslop.toml': 'fail_on = "warning"\n' });
  assert.equal(await run(config, []), 1, 'the config sets the default');
  assert.equal(await run(config, ['--fail-on', 'error']), 0, 'the flag wins');
});

test('--changed scans the files git says changed, found by path from the project folder', async () => {
  const outer = mkdtempSync(join(tmpdir(), 'unslop-changed-'));
  dirs.push(outer);
  const root = join(outer, 'game');
  mkdirSync(root);
  const put = (rel, text) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
  put('project.godot', projectGodot('4.3', 'main.tscn'));
  put('main.tscn', '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n');
  put('old.gd', OLD);
  put('mine.gd', 'extends Node\n');
  put('gone.gd', 'extends Node\n');
  git(outer, ['init', '-q']);
  git(outer, ['add', '-A']);
  git(outer, ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'start']);
  const quiet = await runCli(['scan', '--changed', '--short', '--no-color'], { cwd: root });
  assert.equal(quiet.out.trim(), '', 'nothing changed, nothing to say, and the old file is not looked at');
  const nothing = await runCli(['scan', '--changed', '--no-color'], { cwd: root });
  assert.match(nothing.out, /Scanning the 0 files that git says changed: nothing differs from the last commit\./);
  put('mine.gd', 'extends KinematicBody2D\n');
  put('new/deep.gd', 'extends KinematicBody2D\n');
  put('notes.md', 'not a script\n');
  rmSync(join(root, 'gone.gd'));
  assert.deepEqual(changedFiles(root).sort(), ['mine.gd', 'new/deep.gd', 'notes.md'], 'a deleted file is not a changed file, and a new folder is listed by its files');
  const counted = await runCli(['scan', '--changed', '--no-color'], { cwd: root });
  assert.match(counted.out, /Scanning the 2 files that git says changed\./, 'only what the scanner reads is counted');
  const changed = await runCli(['scan', '--changed', '--short', '--no-color'], { cwd: root });
  assert.deepEqual(changed.out.trim().split('\n').map((l) => l.split(':')[0]), ['mine.gd', 'new/deep.gd'], 'a new folder is listed by its files, and paths are the project\'s, not the repository\'s');
  assert.equal(changed.code, 1);
  const named = await runCli(['scan', '--changed', '--files', 'old.gd'], { cwd: root }).catch((e) => e);
  assert.match(String(named), /--changed picks the files itself\./);
  const loose = mkdtempSync(join(tmpdir(), 'unslop-loose-'));
  dirs.push(loose);
  writeFileSync(join(loose, 'a.gd'), OLD);
  await assert.rejects(runCli(['scan', '--changed'], { cwd: loose }), /--changed needs a Godot project/);
  const plain = temp({ 'c.gd': OLD });
  await assert.rejects(runCli(['scan', '--changed'], { cwd: plain }), /--changed needs the project to be in a git repository/);
});

test('check takes strict and the engine path from the config, and --binary and --strict still win', { skip: process.platform === 'win32' }, async () => {
  const bin = temp({});
  const engine = fakeGodot(bin);
  const root = temp({ 'c.gd': 'extends Node2D\n', '.unslop.toml': `strict = true\ngodot_path = "${engine}"\n` }, { feature: '4.2' });
  const result = await runCli(['check', '--json'], { cwd: root });
  const doc = JSON.parse(result.out);
  assert.equal(doc.engine.strict, true);
  assert.equal(doc.binary.path, engine);
  const version = await runCli(['version', '--json'], { cwd: root });
  assert.deepEqual(JSON.parse(version.out).binaries.map((b) => b.path), [engine], 'version lists the binary the config names, and does not go looking for others');
  const other4 = temp({ 'c.gd': 'extends Node2D\n', '.unslop.toml': `godot_path = "${engine}"\n` }, { feature: '4.4' });
  assert.equal(JSON.parse((await runCli(['check', '--json'], { cwd: other4 })).out).binary.path, engine, 'the named engine is used even when another one matches the project better');
  const off = temp({ 'c.gd': 'extends Node2D\n', '.unslop.toml': `strict = false\ngodot_path = "${engine}"\n` }, { feature: '4.2' });
  assert.equal(JSON.parse((await runCli(['check', '--json', '--strict'], { cwd: off })).out).engine.strict, true, 'the flag turns it on');
  const other = fakeGodot(temp({}));
  assert.equal(JSON.parse((await runCli(['check', '--json', '--binary', other], { cwd: root })).out).binary.path, other, '--binary beats godot_path');
  assert.ok(!JSON.parse((await runCli(['version', '--json', '--binary', other], { cwd: root })).out).binaries.some((b) => b.path === engine), '--binary names the one engine');
});

test('version says when the target comes from the config', async () => {
  const root = temp({ '.unslop.toml': 'target = "4.2"\n' });
  const text = (await runCli(['version', '--no-color', '--binary', '/nonexistent/godot'], { cwd: root })).out;
  assert.match(text, /target\s+Godot 4\.2\s+\(from \.unslop\.toml/);
});

test('every rule is still reachable by the pattern the config uses', () => {
  withProject({ 'project.godot': projectGodot('4.3', 'main.tscn'), 'main.tscn': '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n', 'c.gd': OLD, '.unslop.toml': 'ignore = ["V00?"]\n' }, (project) => {
    assert.deepEqual(scanProject(project).findings.map((f) => f.id), [], 'V001 is a V00? rule');
  });
});
