// UNSLOP_ENGINE_TESTS=/path/to/godot node --test tests/playtest-engine.test.mjs
import assert from 'node:assert/strict';
import { appendFileSync, copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { FIXTURES, runCli } from './helpers.mjs';

const engine = process.env.UNSLOP_ENGINE_TESTS;
const engineArgs = engine && engine !== '1' ? ['--binary', engine] : [];
const engineTest = { skip: !engine, timeout: 150_000 };
const MENU = 'res://menu.tscn';
const ROUND = 'res://round.tscn';
const ROUND_TEXT = 'Ready, set, go!';
const ROUND_LABEL = { type: 'Label', path: '/root/Round', text: ROUND_TEXT, disabled: false };

function projectCopy(t) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-playtest-engine-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const file of ['project.godot', 'menu.tscn', 'menu.gd', 'round.tscn']) {
    copyFileSync(join(FIXTURES, 'playtest', file), join(root, file));
  }
  return root;
}

function edit(root, file, change) {
  const path = join(root, file);
  writeFileSync(path, change(readFileSync(path, 'utf8')));
}

async function play(root, code, { args = [], steps = [] } = {}) {
  const reply = await runCli(['playtest', root, '--json', ...engineArgs, ...args, ...steps.map((step) => `--step=${step}`)]);
  assert.equal(reply.code, code, reply.err || reply.out);
  const { playtest } = JSON.parse(reply.out);
  assert.equal(playtest.requested, steps.length);
  assert.equal(playtest.timed_out, false);
  assert.equal(playtest.crashed, false);
  return playtest;
}

test('playtest inspects the chosen scene with no steps', engineTest, async (t) => {
  const report = await play(projectCopy(t), 0, { args: ['--scene', ROUND] });
  assert.equal(report.outcome, 'inspect');
  assert.equal(report.scene, ROUND);
  assert.deepEqual(report.steps, []);
  assert.deepEqual(report.engine_errors, []);
  assert.deepEqual(report.screen, { scene: ROUND, paused: false, omitted: 0, controls: [ROUND_LABEL] });
});

test('playtest identifies the Control intercepting a click and stops the plan', engineTest, async (t) => {
  const report = await play(projectCopy(t), 1, {
    steps: ['see Play', 'click Play', `see ${ROUND_TEXT}`],
  });
  assert.equal(report.outcome, 'fail');
  assert.deepEqual(report.engine_errors, []);
  assert.equal(report.screen.scene, MENU);
  assert.deepEqual(report.steps.map(({ step, ok }) => [step, ok]), [['see Play', true], ['click Play', false]]);
  assert.match(report.steps[1].detail, /\/root\/Menu\/Play did not emit pressed/);
  assert.match(report.steps[1].detail, /\/root\/Menu\/Glass received the mouse press/);
});

test('playtest clicks through mouse-ignoring glass, changes scenes and pauses on a game action', engineTest, async (t) => {
  const root = projectCopy(t);
  const glass = '[node name="Glass" type="ColorRect" parent="."]';
  edit(root, 'menu.tscn', (scene) => scene.replace(glass, glass + '\nmouse_filter = 2'));
  appendFileSync(join(root, 'project.godot'), '\n[input]\nplaytest_pause={"deadzone": 0.5, "events": []}\n');
  writeFileSync(join(root, 'round.tscn'), `[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://round.gd" id="1"]

[node name="Round" type="Label"]
script = ExtResource("1")
text = "${ROUND_TEXT}"
`);
  writeFileSync(join(root, 'round.gd'), `extends Label

var received_press := false

func _input(event: InputEvent) -> void:
\tif event.is_action_pressed("playtest_pause"):
\t\treceived_press = true
\telif received_press and event.is_action_released("playtest_pause"):
\t\tget_tree().paused = true
`);
  const files = readdirSync(root).sort();
  const before = files.map((name) => readFileSync(join(root, name)));
  const steps = ['click /root/Menu/Play', `scene ${ROUND}`, `see ${ROUND_TEXT}`, 'paused false',
    'press playtest_pause', 'wait 3', 'paused true'];
  const report = await play(root, 0, { steps });
  assert.equal(report.outcome, 'pass');
  assert.equal(report.scene, MENU);
  assert.deepEqual(report.steps.map(({ step, ok }) => [step, ok]), steps.map((step) => [step, true]));
  assert.match(report.steps[0].detail, /\/root\/Menu\/Play emitted pressed/);
  assert.ok(report.steps[5].frame - report.steps[4].frame >= 3, 'wait advances the requested frames');
  assert.deepEqual(report.screen, { scene: ROUND, paused: true, omitted: 0, controls: [ROUND_LABEL] });
  assert.deepEqual(report.engine_errors, []);
  assert.deepEqual(readdirSync(root).sort(), files);
  assert.deepEqual(files.map((name) => readFileSync(join(root, name))), before);
});

test('playtest reports both paths when two visible buttons share a label', engineTest, async (t) => {
  const root = projectCopy(t);
  appendFileSync(join(root, 'menu.tscn'), `
[node name="OtherPlay" type="Button" parent="."]
offset_top = 150.0
offset_right = 100.0
offset_bottom = 190.0
text = "Play"
`);
  const report = await play(root, 1, { steps: ['click Play'] });
  assert.equal(report.outcome, 'fail');
  assert.deepEqual(report.engine_errors, []);
  assert.equal(report.steps[0].ok, false);
  assert.match(report.steps[0].detail, /Ambiguous button/);
  assert.match(report.steps[0].detail, /\/root\/Menu\/Play\b/);
  assert.match(report.steps[0].detail, /\/root\/Menu\/OtherPlay\b/);
});

test('playtest reports a disabled button addressed by path', engineTest, async (t) => {
  const root = projectCopy(t);
  edit(root, 'menu.tscn', (scene) => scene.replace('text = "Play"', 'disabled = true\ntext = "Play"'));
  const report = await play(root, 1, { steps: ['click /root/Menu/Play'] });
  assert.equal(report.outcome, 'fail');
  assert.deepEqual(report.engine_errors, []);
  assert.equal(report.steps[0].ok, false);
  assert.match(report.steps[0].detail, /\/root\/Menu\/Play is disabled/);
  assert.deepEqual(report.screen.controls, [{ type: 'Button', path: '/root/Menu/Play', text: 'Play', disabled: true }]);
});

test('playtest shows a short-lived cue on a failed text assertion', engineTest, async (t) => {
  const root = projectCopy(t);
  writeFileSync(join(root, 'menu.gd'), `extends Control

func _ready() -> void:
\tfor frame in range(10):
\t\tawait get_tree().process_frame
\t$Play.text = "Dash now"
\tawait get_tree().process_frame
\t$Play.text = "Play"
`);
  const report = await play(root, 1, { steps: ['see Parry now'] });
  assert.deepEqual(report.engine_errors, []);
  assert.match(report.steps[0].detail, /while waiting included "Dash now"/);
  assert.equal(report.screen.controls[0].text, 'Play');
});

test('playtest reports an incomplete run when the scene quits before a step can run', engineTest, async (t) => {
  const root = projectCopy(t);
  writeFileSync(join(root, 'menu.gd'), 'extends Control\n\nfunc _ready() -> void:\n\tget_tree().quit()\n');
  const report = await play(root, 2, { steps: ['see Play'] });
  assert.equal(report.outcome, 'incomplete');
  assert.deepEqual(report.steps, []);
  assert.equal(report.screen, null);
  assert.ok(report.notes.some((note) => /before the playtest finished/.test(note)), report.notes.join('\n'));
});

test('playtest fails when the running game reports an engine error even if the step passes', engineTest, async (t) => {
  const root = projectCopy(t);
  const error = 'Playtest fixture runtime error.';
  writeFileSync(join(root, 'menu.gd'), `extends Control\n\nfunc _ready() -> void:\n\tpush_error("${error}")\n`);
  const report = await play(root, 1, { steps: ['see Play'] });
  assert.equal(report.outcome, 'fail');
  assert.deepEqual(report.steps.map(({ step, ok }) => [step, ok]), [['see Play', true]]);
  assert.equal(report.screen.scene, MENU);
  assert.ok(report.engine_errors.some(({ message }) => message === error), JSON.stringify(report.engine_errors));
});
