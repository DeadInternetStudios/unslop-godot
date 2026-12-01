// G016 is about one audio player that has to play several sounds. The rule is quiet unless the player stays (it is not a
// pool member, a loop variable or one made for the call) and the sounds really can land on top of each other. These
// cases are about that evidence and about the words; the plain cases are fixtures.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectGodot, withProject } from './harness.mjs';
import { lib } from './helpers.mjs';

const { scanProject } = await lib('engine/scan.mjs');

const run = (extra, version = '4.3') => withProject({ 'project.godot': projectGodot(version), ...extra }, (project) => scanProject(project, { only: ['G016'] }).findings);

const COIN = 'const COIN := preload("res://audio/coin.wav")\nconst HIT := preload("res://audio/hit.wav")\n';
const script = (body, head = '@onready var sfx: AudioStreamPlayer = $Sfx\n') => `extends Node\n\n${COIN}\n${head}\n\n${body}\n`;
const SWAP = 'func play_sfx(sound: AudioStream) -> void:\n\tsfx.stream = sound\n\tsfx.play()';

const scene = (nodes = '[node name="Sfx" type="AudioStreamPlayer" parent="."]\n', root = 'Node') => `[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://main.gd" id="1_m"]\n\n[node name="Main" type="${root}"]\nscript = ExtResource("1_m")\n\n${nodes}`;

test('G016 names the player and the function, and does not send the reader to max_polyphony', () => {
  const found = run({ 'main.gd': script(SWAP) });
  assert.equal(found.length, 1);
  assert.equal(found[0].line, 10);
  assert.match(found[0].message, /^`sfx` is one AudioStreamPlayer that is handed a different `stream` before `play\(\)` \(`play_sfx\(\)` plays whatever sound it is given\)\. A new stream cuts the sound that is still playing, whatever `max_polyphony` is,/);
  assert.equal(found[0].confidence, 'medium');
  assert.equal(found[0].severity, 'warning');
  assert.equal(found[0].fix.tier, 'manual');
  assert.match(found[0].fix.note, /its own AudioStreamPlayer node/);
  assert.match(found[0].fix.note, /`AudioStreamPolyphonic` stream: call `play\(\)` on the player once, then `play_stream\(\)` on its `get_stream_playback\(\)`/);
  assert.match(found[0].fix.note, /Raising `max_polyphony` does not help here/);
  assert.deepEqual(found[0].facts, { player: 'AudioStreamPlayer', receiver: 'sfx', lines: [10], sameFrame: false });
  assert.match(found[0].docs[0], /class-audiostreamplayer-property-stream$/);
});

test('G016 is sure when two sounds are started one after the other in the same frame', () => {
  const body = 'func _on_rocket_fired() -> void:\n\tsfx.stream = COIN\n\tsfx.play()\n\tprint("fired")\n\tsfx.stream = HIT\n\tsfx.play()';
  const found = run({ 'main.gd': script(body) });
  assert.equal(found.length, 1);
  assert.equal(found[0].confidence, 'high');
  assert.match(found[0].message, /^`sfx` gets `stream` and `play\(\)` twice in a row \(lines 10, 13\) with nothing awaited between: the second sound replaces the first on the same player, and the first is never heard\. Measured: one sound, not two, even with `max_polyphony` 4\.$/);
  assert.equal(found[0].facts.sameFrame, true);
});

test('G016 reads an await between two sounds as a story, not as sounds that pile up', () => {
  const story = (between) => `func _on_call() -> void:\n\tsfx.stream = COIN\n\tsfx.play()\n\t${between}\n\tsfx.stream = HIT\n\tsfx.play()`;
  assert.equal(run({ 'main.gd': script(story('await sfx.finished')) }).length, 0);
  assert.equal(run({ 'main.gd': script(story('await get_tree().create_timer(1.0).timeout')) }).length, 0);
  assert.equal(run({ 'main.gd': script(story('print("next")')) }).length, 1);
});

test('G016 pairs a stream with the play that comes after it in the same run of code', () => {
  assert.equal(run({ 'main.gd': script('func play_sfx(sound: AudioStream) -> void:\n\tsfx.stream = sound\n\tawait get_tree().process_frame\n\tsfx.play()') }).length, 0, 'time passes between the two');
  const branches = 'func _on_event(kind: String) -> void:\n\tif kind == "coin":\n\t\tsfx.stream = COIN\n\telse:\n\t\tsfx.stream = HIT\n\t\tsfx.play()';
  assert.equal(run({ 'main.gd': script(branches) }).length, 0, 'a stream set in one branch is not played by the other');
  const both = 'func _on_event(kind: String) -> void:\n\tif kind == "coin":\n\t\tsfx.stream = COIN\n\telse:\n\t\tsfx.stream = HIT\n\tsfx.play()';
  assert.equal(run({ 'main.gd': script(both) }).length, 1, 'a choice of sound that is played after the choice is made');
});

test('G016 counts different sounds, not places that set the stream', () => {
  const twice = (a, b) => `func _on_coin() -> void:\n\tsfx.stream = ${a}\n\tsfx.play()\n\n\nfunc _on_hit() -> void:\n\tsfx.stream = ${b}\n\tsfx.play()`;
  assert.equal(run({ 'main.gd': script(twice('COIN', 'COIN')) }).length, 0, 'the same sound again is the business of max_polyphony');
  const found = run({ 'main.gd': script(twice('COIN', 'HIT')) });
  assert.equal(found.length, 1);
  assert.match(found[0].message, /\(on lines 10, 15\)/);
  assert.equal(found[0].confidence, 'medium');
  assert.equal(run({ 'main.gd': script('func _on_coin() -> void:\n\tsfx.stream = COIN\n\tsfx.play()') }).length, 0, 'one sound through one player is fine');
});

test('G016 reports a player once, however many functions hand it a sound', () => {
  const body = `${SWAP}\n\n\nfunc play_ui(sound: AudioStream) -> void:\n\tsfx.stream = sound\n\tsfx.play()\n\n\nfunc play_voice_over(sound: AudioStream) -> void:\n\tui.stream = sound\n\tui.play()`;
  const found = run({ 'main.gd': script(body, '@onready var sfx: AudioStreamPlayer = $Sfx\n@onready var ui: AudioStreamPlayer = $Ui\n') });
  assert.equal(found.length, 2);
  assert.deepEqual(found.map((f) => f.facts.receiver), ['sfx', 'ui']);
  assert.deepEqual(found[0].facts.lines, [11, 16]);
});

test('G016 finds the player through the ways a script can name it', () => {
  const via = (head, recv) => run({ 'main.gd': script(`func play_sfx(sound: AudioStream) -> void:\n\t${recv}.stream = sound\n\t${recv}.play()`, head), 'main.tscn': scene() }).length;
  assert.equal(via('', '$Sfx'), 1, 'a node path the scene resolves');
  assert.equal(via('', 'get_node("Sfx")'), 1);
  assert.equal(via('', '$"Sfx"'), 1);
  assert.equal(via('', '$Nothing'), 0, 'a path the scene does not know');
  assert.equal(via('@onready var sfx: AudioStreamPlayer = $Sfx\n', 'sfx'), 1);
  assert.equal(via('@export var sfx: AudioStreamPlayer\n', 'self.sfx'), 1);
  assert.equal(via('@export var sfx: Node\n', 'sfx'), 0, 'a Node could be anything');
  assert.equal(run({ 'main.gd': script('func play_sfx(sound: AudioStream) -> void:\n\t$Sfx.stream = sound\n\t$Sfx.play()') }).length, 0, 'no scene and no annotation: not known to be a player');
  const unique = scene('[node name="Sfx" type="AudioStreamPlayer" parent="." unique_name_in_owner=true]\n');
  assert.equal(run({ 'main.gd': script('func play_sfx(sound: AudioStream) -> void:\n\t%Sfx.stream = sound\n\t%Sfx.play()', ''), 'main.tscn': unique }).length, 1);
});

test('G016 covers a script that is the player, and the 2D and 3D players', () => {
  const own = run({ 'main.gd': 'extends AudioStreamPlayer\n\n\nfunc play_sound(sound: AudioStream) -> void:\n\tstream = sound\n\tplay()\n' });
  assert.equal(own.length, 1);
  assert.match(own[0].message, /^This script is one AudioStreamPlayer that is handed a different `stream`/);
  assert.equal(own[0].facts.receiver, 'self');
  const shadow = run({ 'main.gd': 'extends AudioStreamPlayer\n\n\nfunc play_sound(stream: AudioStream) -> void:\n\tstream = stream\n\tplay()\n' });
  assert.equal(shadow.length, 0, 'a parameter called stream is not the property');
  for (const kind of ['AudioStreamPlayer2D', 'AudioStreamPlayer3D']) {
    const found = run({ 'main.gd': script(SWAP, `@onready var sfx: ${kind} = $Sfx\n`) });
    assert.equal(found.length, 1, kind);
    assert.match(found[0].message, new RegExp(`is one ${kind} that`));
    assert.match(found[0].docs[0], new RegExp(`class-${kind.toLowerCase()}-property-stream$`));
  }
  assert.equal(run({ 'main.gd': 'extends Node\n\nfunc play(sound: AudioStream) -> void:\n\tstream = sound\n\tplay()\n' }).length, 0, 'a Node has neither');
});

test('G016 stays quiet about a player that is not certain to be the same one', () => {
  const quiet = (head, body) => run({ 'main.gd': script(body, head) }).length;
  assert.equal(quiet('@export var players: Array[AudioStreamPlayer] = []\n', 'func play_sfx(sound: AudioStream) -> void:\n\tfor p in players:\n\t\tif not p.playing:\n\t\t\tp.stream = sound\n\t\t\tp.play()\n\t\t\treturn'), 0, 'a loop variable');
  assert.equal(quiet('@export var players: Array[AudioStreamPlayer] = []\n', 'func play_sfx(sound: AudioStream) -> void:\n\tvar p: AudioStreamPlayer = players.pick_random()\n\tp.stream = sound\n\tp.play()'), 0, 'one picked from a pool');
  assert.equal(quiet('', 'func play_sfx(sound: AudioStream) -> void:\n\tvar p := AudioStreamPlayer.new()\n\tadd_child(p)\n\tp.stream = sound\n\tp.play()'), 0, 'one made for the call');
  assert.equal(quiet('', 'func play_on(p: AudioStreamPlayer, sound: AudioStream) -> void:\n\tp.stream = sound\n\tp.play()'), 0, 'one that is handed in');
  assert.equal(quiet('var sfx: AudioStreamPlayer\n', 'func play_sfx(sound: AudioStream) -> void:\n\tsfx = _next_player()\n\tsfx.stream = sound\n\tsfx.play()'), 0, 'a variable that is set again outside _ready');
  assert.equal(quiet('var sfx: AudioStreamPlayer\n', 'func _ready() -> void:\n\tsfx = AudioStreamPlayer.new()\n\tadd_child(sfx)\n\n\nfunc play_sfx(sound: AudioStream) -> void:\n\tsfx.stream = sound\n\tsfx.play()'), 1, 'one that is made once in _ready is the same player every time');
  assert.equal(quiet('@export var players: Array[AudioStreamPlayer] = []\n', 'func play_sfx(sound: AudioStream, i: int) -> void:\n\tplayers[i].stream = sound\n\tplayers[i].play()'), 0, 'an element of a pool');
});

test('G016 leaves music, ambience, speech and a player that starts by itself alone', () => {
  for (const name of ['MusicPlayer', 'Bgm', 'AmbientLoop', 'VoiceOver', 'Dialogue', 'Soundtrack']) {
    const found = run({ 'main.gd': script('func play_it(sound: AudioStream) -> void:\n\t$X.stream = sound\n\t$X.play()'.replaceAll('$X', `$${name}`), ''), 'main.tscn': scene(`[node name="${name}" type="AudioStreamPlayer" parent="."]\n`) });
    assert.equal(found.length, 0, name);
  }
  const bus = scene('[node name="Player" type="AudioStreamPlayer" parent="."]\nbus = &"Music"\n');
  assert.equal(run({ 'main.gd': script('func play_it(sound: AudioStream) -> void:\n\t$Player.stream = sound\n\t$Player.play()', ''), 'main.tscn': bus }).length, 0, 'the Music bus');
  const auto = scene('[node name="Player" type="AudioStreamPlayer" parent="."]\nautoplay = true\n');
  assert.equal(run({ 'main.gd': script('func play_it(sound: AudioStream) -> void:\n\t$Player.stream = sound\n\t$Player.play()', ''), 'main.tscn': auto }).length, 0, 'autoplay');
  assert.equal(run({ 'main.gd': script('func play_music(track: AudioStream) -> void:\n\tmusic.stream = track\n\tmusic.play()', '@onready var music: AudioStreamPlayer = $Music\n') }).length, 0, 'the variable is called music');
});

test('G016 stays quiet when the code asks whether the player is busy, or stops it first', () => {
  assert.equal(run({ 'main.gd': script('func play_sfx(sound: AudioStream) -> void:\n\tif sfx.playing:\n\t\treturn\n\tsfx.stream = sound\n\tsfx.play()') }).length, 0);
  assert.equal(run({ 'main.gd': script('func play_sfx(sound: AudioStream) -> void:\n\tsfx.stop()\n\tsfx.stream = sound\n\tsfx.play()') }).length, 0, 'replacing it on purpose');
  assert.equal(run({ 'main.gd': script('func play_sfx(sound: AudioStream) -> void:\n\tsfx.stream = sound\n\tsfx.play()\n\tsfx.stop()') }).length, 1, 'a stop after the play does not make the play safe');
});

test('G016 does not mind a stream made here, which is how a polyphonic or random one is set up', () => {
  const poly = 'func _ready() -> void:\n\tvar poly := AudioStreamPolyphonic.new()\n\tpoly.polyphony = 8\n\tsfx.stream = poly\n\tsfx.play()';
  assert.equal(run({ 'main.gd': script(poly) }).length, 0);
  const random = 'func _ready() -> void:\n\tsfx.stream = AudioStreamRandomizer.new()\n\tsfx.play()';
  assert.equal(run({ 'main.gd': script(random) }).length, 0);
  assert.equal(run({ 'main.gd': script('func _ready() -> void:\n\tsfx.stream = load("res://audio/coin.wav")\n\tsfx.play()') }).length, 0, 'a file that is named in the code is one sound');
  assert.equal(run({ 'main.gd': script('func _ready() -> void:\n\tsfx.stream = load(PATH)\n\tsfx.play()', 'const PATH := "res://audio/coin.wav"\n@onready var sfx: AudioStreamPlayer = $Sfx\n') }).length, 0, 'also by a constant');
  assert.equal(run({ 'main.gd': script('func _ready() -> void:\n\tsfx.stream = load(path_for(1))\n\tsfx.play()') }).length, 1, 'a path that is worked out is not');
});

// ---- play() in a loop -----------------------------------------------------------------------

const loop = (body, props = '') => ({ 'main.gd': `extends Node\n\n@export var enemies: Array[Node] = []\n\n\n${body}\n`, 'main.tscn': scene(`[node name="Hit" type="AudioStreamPlayer" parent="."]\n${props}`) });
const BOMB = 'func _on_bomb() -> void:\n\tfor enemy in enemies:\n\t\tenemy.queue_free()\n\t\t$Hit.play()';

test('G016 says a loop of plays on a default player is heard once, and how to fix it', () => {
  const found = run(loop(BOMB));
  assert.equal(found.length, 1);
  assert.equal(found[0].line, 9);
  assert.equal(found[0].severity, 'advisory');
  assert.equal(found[0].confidence, 'medium');
  assert.match(found[0].message, /^`\$Hit\.play\(\)` runs once for each round of the loop in `_on_bomb\(\)`, in one frame, and `\$Hit` has the default `max_polyphony` of 1 \(`Hit` in `main\.tscn`\): each play replaces the one before it, so the sound is heard once however many rounds there are\./);
  assert.match(found[0].fix.note, /Raise `max_polyphony` on `Hit` \(Inspector, Playback, Max Polyphony, or `\$Hit\.max_polyphony = 4` in code\)/);
  assert.match(found[0].docs[0], /class-audiostreamplayer-property-max-polyphony$/);
  assert.deepEqual(found[0].facts, { player: 'AudioStreamPlayer', receiver: '$Hit', function: '_on_bomb', maxPolyphony: 1 });
});

test('G016 takes a polyphony that is set to more than 1 in the scene or in the code as dealt with', () => {
  assert.equal(run(loop(BOMB, 'max_polyphony = 2\n')).length, 0);
  assert.equal(run(loop(BOMB, 'max_polyphony = 1\n')).length, 1, 'a 1 that is written out is still 1');
  assert.equal(run(loop(`func _ready() -> void:\n\t$Hit.max_polyphony = 4\n\n\n${BOMB}`)).length, 0);
});

test('G016 reads a loop that waits, ends early or plays once as not piling plays on one frame', () => {
  assert.equal(run(loop('func _on_bomb() -> void:\n\tfor enemy in enemies:\n\t\t$Hit.play()\n\t\tawait get_tree().create_timer(0.3).timeout')).length, 0);
  assert.equal(run(loop('func _on_bomb() -> void:\n\tfor enemy in enemies:\n\t\tif enemy.armored:\n\t\t\t$Hit.play()\n\t\t\tbreak')).length, 0);
  assert.equal(run(loop('func _on_bomb() -> void:\n\tfor enemy in enemies:\n\t\tenemy.queue_free()\n\t$Hit.play()')).length, 0, 'the play is after the loop');
  assert.equal(run(loop('func _on_bomb() -> void:\n\tfor enemy in enemies:\n\t\tif not $Hit.playing:\n\t\t\t$Hit.play()')).length, 0);
  assert.equal(run(loop('func _on_bomb() -> void:\n\tvar i := 0\n\twhile i < enemies.size():\n\t\t$Hit.play()\n\t\ti += 1')).length, 1, 'a while loop piles them up too');
  assert.equal(run(loop('func _on_bomb() -> void:\n\tfor enemy in enemies:\n\t\tenemy.died.connect(func(): $Hit.play())')).length, 0, 'a lambda runs later');
});

test('G016 needs the scene to show the player in the loop form', () => {
  const body = '@export var hit: AudioStreamPlayer\n\n\nfunc _on_bomb() -> void:\n\tfor enemy in enemies:\n\t\thit.play()';
  assert.equal(run({ 'main.gd': `extends Node\n\n@export var enemies: Array[Node] = []\n${body}\n` }).length, 0, 'an exported player whose node is not known has a polyphony that is not known');
  assert.equal(run({ 'main.gd': `extends Node\n\n@export var enemies: Array[Node] = []\n@onready var hit: AudioStreamPlayer = $Hit\n\n\nfunc _on_bomb() -> void:\n\tfor enemy in enemies:\n\t\thit.play()\n`, 'main.tscn': scene('[node name="Hit" type="AudioStreamPlayer" parent="."]\n') }).length, 1, 'one that is found by path is');
});

test('G016 leaves test scripts, tool scripts and old projects alone', () => {
  const files = { 'main.gd': script(SWAP) };
  assert.equal(run(files).length, 1);
  assert.equal(run({ 'main.gd': `@tool\n${files['main.gd']}` }).length, 0);
  assert.equal(run({ 'tests/test_audio.gd': files['main.gd'] }).length, 0);
  withProject({ 'project.godot': 'config_version=4\n\n[application]\n\nconfig/name="old"\n', ...files }, (project) => {
    assert.equal(scanProject(project, { only: ['G016'] }).findings.length, 0, 'a Godot 3 project');
  });
});
