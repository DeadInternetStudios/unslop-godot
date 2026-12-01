// N001 asks for evidence that a navigation region comes into the world together with the script, and for a query that
// is made at once. These cases are about that evidence and about the words; the plain cases are fixtures.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectGodot, withProject } from './harness.mjs';
import { lib } from './helpers.mjs';

const { scanProject } = await lib('engine/scan.mjs');

const run = (extra, version = '4.3') => withProject({ 'project.godot': projectGodot(version), ...extra }, (project) => scanProject(project, { only: ['N001'] }).findings);

const level = (dim = '2D', props = null) => {
  const prop = dim === '2D' ? 'navigation_polygon' : 'navigation_mesh';
  const resource = dim === '2D' ? 'NavigationPolygon' : 'NavigationMesh';
  const root = dim === '2D' ? 'Node2D' : 'Node3D';
  return `[gd_scene load_steps=3 format=3]\n\n[ext_resource type="Script" path="res://unit.gd" id="1_u"]\n\n[sub_resource type="${resource}" id="M"]\n\n[node name="Level" type="${root}"]\n\n[node name="Region" type="NavigationRegion${dim}" parent="."]\n${props ?? `${prop} = SubResource("M")\n`}\n[node name="Unit" type="${root}" parent="."]\nscript = ExtResource("1_u")\n`;
};
const unit = (body, extends_ = 'Node2D') => `extends ${extends_}\n\n\n${body}\n`;
const READY = 'func _ready() -> void:\n\tvar map := get_world_2d().navigation_map\n\tvar path := NavigationServer2D.map_get_path(map, global_position, Vector2(190, 190), true)\n\tprint(path)';

test('N001 names the query, the answer it gets and the region that comes in with it', () => {
  const found = run({ 'level.tscn': level(), 'unit.gd': unit(READY) });
  assert.equal(found.length, 1);
  assert.equal(found[0].line, 6);
  assert.match(found[0].message, /^`NavigationServer2D\.map_get_path\(\.\.\.\)` runs in `_ready\(\)`, in the same frame as the `NavigationRegion2D` \(`Region` in `level\.tscn`\) is added\./);
  assert.match(found[0].message, /\(1 on 4\.2\.2, 4 to 6 on 4\.7\.2\), so this query gets an empty path \(no points\)\.$/);
  assert.equal(found[0].confidence, 'high');
  assert.equal(found[0].fix.tier, 'manual');
  assert.deepEqual(found[0].facts, { query: 'map_get_path', function: '_ready', dimension: '2D', region: 'Region' });
});

test('N001 says what each closest-point query gets back', () => {
  const body = (call, dim = '2D') => `func _ready() -> void:\n\tvar map := get_world_${dim.toLowerCase()}().navigation_map\n\tvar x = NavigationServer${dim}.${call}\n\tprint(x)`;
  const point = run({ 'level.tscn': level('3D'), 'unit.gd': unit(body('map_get_closest_point(map, Vector3.ONE)', '3D'), 'Node3D') });
  assert.match(point[0].message, /so this query gets the origin\.$/);
  const owner = run({ 'level.tscn': level('3D'), 'unit.gd': unit(body('map_get_closest_point_owner(map, Vector3.ONE)', '3D'), 'Node3D') });
  assert.match(owner[0].message, /so this query gets an invalid RID\.$/);
  const normal = run({ 'level.tscn': level('3D'), 'unit.gd': unit(body('map_get_closest_point_normal(map, Vector3.ONE)', '3D'), 'Node3D') });
  assert.match(normal[0].message, /so this query gets a zero vector\.$/);
  assert.equal(run({ 'level.tscn': level(), 'unit.gd': unit(body('map_get_closest_point_normal(map, Vector2.ONE)')) }).length, 0, 'the 2D server has no such query, and says so itself');
});

test('N001 words the way out for the version the project is on', () => {
  const closest = unit('func _ready() -> void:\n\tvar map := get_world_2d().navigation_map\n\tprint(NavigationServer2D.map_get_closest_point(map, Vector2(500, 500)))');
  const now = run({ 'level.tscn': level(), 'unit.gd': closest }, '4.3');
  assert.match(now[0].fix.note, /wait until `NavigationServer2D\.map_get_iteration_id\(map\) > 0`/);
  const old = run({ 'level.tscn': level(), 'unit.gd': closest }, '4.2');
  assert.doesNotMatch(old[0].fix.note, /map_get_iteration_id/, 'it does not exist before 4.3');
  assert.match(old[0].fix.note, /ask again on later physics frames/);
  const path = run({ 'level.tscn': level(), 'unit.gd': unit(READY) }, '4.2');
  assert.match(path[0].fix.note, /while path\.is_empty\(\): await get_tree\(\)\.physics_frame/);
  assert.match(path[0].fix.note, /1 frame on 4\.2\.2 and after 4 to 6 on 4\.7\.2/);
});

test('N001 speaks for _ready and _enter_tree, and for nothing that runs later', () => {
  const where = (fn, extra = '') => run({ 'level.tscn': level(), 'unit.gd': unit(`${extra}func ${fn} -> void:\n\tprint(NavigationServer2D.map_get_path(get_world_2d().navigation_map, global_position, Vector2(190, 190), true))`) }).length;
  assert.equal(where('_ready()'), 1);
  assert.equal(where('_enter_tree()'), 1);
  assert.equal(where('_process(_delta: float)'), 0);
  assert.equal(where('_physics_process(_delta: float)'), 0);
  assert.equal(where('_on_button_pressed()'), 0);
  assert.equal(where('_init()'), 0, 'a node that is not in the tree has no map to ask');
});

test('N001 gives way to an await that comes before the query, not after it', () => {
  const ask = 'var path := NavigationServer2D.map_get_path(get_world_2d().navigation_map, global_position, Vector2(190, 190), true)';
  const before = run({ 'level.tscn': level(), 'unit.gd': unit(`func _ready() -> void:\n\tawait get_tree().create_timer(0.5).timeout\n\t${ask}\n\tprint(path)`) });
  assert.equal(before.length, 0);
  const after = run({ 'level.tscn': level(), 'unit.gd': unit(`func _ready() -> void:\n\t${ask}\n\tawait get_tree().physics_frame\n\tprint(path)`) });
  assert.equal(after.length, 1, 'the query is already made by then');
});

test('N001 needs a region with a mesh that is in the same scene tree', () => {
  assert.equal(run({ 'level.tscn': level('2D', ''), 'unit.gd': unit(READY) }).length, 0, 'a region with nothing in it');
  assert.equal(run({ 'unit.gd': unit(READY) }).length, 0, 'no scene says a region is there');
  const baked = level('2D', 'navigation_polygon = ExtResource("2_nav")\n').replace('[sub_resource', '[ext_resource type="NavigationPolygon" path="res://nav.tres" id="2_nav"]\n\n[sub_resource');
  assert.equal(run({ 'level.tscn': baked, 'unit.gd': unit(READY) }).length, 1, 'a mesh that is a file counts as one');
  const other = level('3D');
  assert.equal(run({ 'level.tscn': other, 'unit.gd': unit(READY, 'Node3D') }).length, 0, 'the region is a 3D one and the query is a 2D one');
});

test('N001 leaves test scripts, tool scripts and old projects alone', () => {
  const code = unit(READY);
  assert.equal(run({ 'level.tscn': level(), 'unit.gd': code }).length, 1);
  assert.equal(run({ 'level.tscn': level(), 'unit.gd': `@tool\n${code}` }).length, 0);
  assert.equal(run({ 'level.tscn': level().replace('res://unit.gd', 'res://tests/test_unit.gd'), 'tests/test_unit.gd': code }).length, 0);
  withProject({ 'project.godot': 'config_version=4\n\n[application]\n\nconfig/name="old"\n', 'level.tscn': level(), 'unit.gd': code }, (project) => {
    assert.equal(scanProject(project, { only: ['N001'] }).findings.length, 0, 'a Godot 3 project');
  });
});

test('N001 is about the server, not about a NavigationAgent or a node of the same name', () => {
  const agent = unit('@onready var agent: NavigationAgent2D = $NavigationAgent2D\n\n\nfunc _ready() -> void:\n\tagent.target_position = Vector2(190, 190)\n\tprint(agent.get_next_path_position())');
  assert.equal(run({ 'level.tscn': level(), 'unit.gd': agent }).length, 0);
  const mine = unit('var NavigationServer2D := Helper.new()\n\n\nfunc _ready() -> void:\n\tprint(NavigationServer2D.map_get_path(null, Vector2.ZERO, Vector2.ONE, true))');
  assert.equal(run({ 'level.tscn': level(), 'unit.gd': mine }).length, 0);
});
