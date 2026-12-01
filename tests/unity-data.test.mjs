// A004 names a Godot replacement for every Unity name. Each replacement must exist in the
// Godot API of every version the skill supports, or the fix would swap one error for another.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lib } from './helpers.mjs';

const { Facts } = await lib('facts.mjs');
const data = await lib('rules/unity-data.mjs');

const TARGETS = ['4.0', '4.3', '4.7'];
const factsFor = Object.fromEntries(TARGETS.map((t) => [t, Facts.load({ target: t })]));

/** The first identifier of a replacement: `-global_transform.basis.z` -> `global_transform`. */
const first = (text) => /^-?\(?(\w+)/.exec(text)?.[1];

function check(label, names, exists) {
  for (const target of TARGETS) {
    test(`${label} exist in Godot ${target}`, () => {
      const facts = factsFor[target];
      const missing = [...new Set(names)].filter((n) => !exists(facts, n));
      assert.deepEqual(missing, []);
    });
  }
}

const isGlobal = (facts, name) => !!facts.resolveGlobal(name);
const onNodes = (facts, name) => !!facts.resolve('Node2D', name) && !!facts.resolve('Node3D', name);

check('Mathf replacements', [...Object.values(data.MATHF_FUNCTIONS), ...Object.values(data.FLOAT_FORMS), ...Object.values(data.INT_FORMS), 'clampf', 'clampi'], isGlobal);
check('log replacements', Object.values(data.LOG_FUNCTIONS), isGlobal);
check('key constants', Object.values(data.KEYCODES), isGlobal);
check('Mathf constants', Object.values(data.MATHF_CONSTANTS).filter((c) => /^[A-Z]+$|^-[A-Z]+$/.test(c)).map((c) => c.replace('-', '')), isGlobal);
check('lifecycle functions', Object.values(data.LIFECYCLE).map((l) => l.to), (facts, name) => !!facts.resolve('Node', name));
check('transform members', Object.values(data.TRANSFORM_MEMBERS).map((m) => m.to).filter((t) => t !== 'self').map(first), onNodes);
check('transform methods', Object.values(data.TRANSFORM_METHODS).map((m) => m.to).filter(Boolean).map(first), onNodes);
check('transform axes', Object.values(data.TRANSFORM_AXES).flatMap((axes) => Object.values(axes)).map(first), onNodes);

check('direction constants', Object.entries(data.VECTOR_CONSTANTS).flatMap(([cls, names]) => names.map((n) => `${cls}.${n.toUpperCase()}`)), (facts, name) => {
  const [cls, member] = name.split('.');
  return !!facts.resolve(cls, member, { kinds: ['constant'] });
});

check('signals of the callbacks', Object.values(data.SIGNAL_CALLBACKS).map((c) => `${c.node}.${c.signal}`), (facts, name) => {
  const [cls, member] = name.split('.');
  return !!facts.resolve(cls, member, { kinds: ['signal'] });
});

// What the rule writes into code besides the tables: `Class.member` that must exist as a method, property or constant.
const WRITTEN = [
  'Time.get_ticks_msec', 'Engine.time_scale', 'Engine.max_fps', 'Engine.get_frames_drawn', 'Node.get_process_delta_time',
  'Node.get_physics_process_delta_time', 'Node.get_tree', 'SceneTree.quit', 'SceneTree.create_timer', 'SceneTree.process_frame',
  'SceneTree.physics_frame', 'SceneTree.current_scene', 'SceneTree.get_first_node_in_group', 'SceneTree.get_nodes_in_group',
  'SceneTree.change_scene_to_file', 'Input.is_key_pressed', 'Input.is_action_pressed', 'Input.is_action_just_pressed',
  'Input.is_action_just_released', 'Input.get_axis', 'Node.get_viewport', 'Viewport.get_mouse_position', 'Viewport.get_visible_rect',
  'Viewport.get_camera_2d', 'Viewport.get_camera_3d', 'CanvasItem.get_global_mouse_position', 'PackedScene.instantiate', 'Node.add_child',
  'Node.queue_free', 'Node.is_in_group', 'Node.add_to_group', 'Node.find_child', 'Node.get_parent', 'Node.get_node', 'Node.process_mode',
  'Node2D.visible', 'Node3D.visible', 'Quaternion.from_euler', 'ConfigFile.set_value', 'ConfigFile.get_value', 'ConfigFile.save',
  'ConfigFile.load', 'PhysicsRayQueryParameters2D.create', 'PhysicsRayQueryParameters3D.create', 'World2D.direct_space_state',
  'World3D.direct_space_state', 'PhysicsDirectSpaceState2D.intersect_ray', 'PhysicsDirectSpaceState3D.intersect_ray',
  'CollisionObject2D.input_pickable', 'RigidBody2D.contact_monitor', 'RigidBody2D.max_contacts_reported',
  'RigidBody3D.contact_monitor', 'RigidBody3D.max_contacts_reported', 'Timer.timeout', 'Timer.wait_time', 'Timer.one_shot',
  'Node.get_child_count', 'Node.reparent', 'Node.get_child', 'Node2D.translate', 'Node3D.translate',
];

check('API named in the notes', WRITTEN, (facts, spec) => {
  const [cls, member] = spec.split('.');
  return !!facts.resolve(cls, member);
});

test('every table entry is spelled the way the rule looks it up', () => {
  for (const name of Object.keys(data.LIFECYCLE)) assert.match(name, /^[A-Z][A-Za-z]+$/);
  for (const name of Object.keys(data.SIGNAL_CALLBACKS)) assert.match(name, /^On[A-Z]\w+$/);
  for (const key of Object.keys(data.LOG_FUNCTIONS)) assert.match(key, /^[A-Z]\w+\.[A-Z]\w+$/);
  for (const key of Object.keys(data.KEYCODES)) assert.match(key, /^[A-Za-z0-9]+$/);
  for (const [cls, names] of Object.entries(data.VECTOR_CONSTANTS)) for (const n of names) assert.equal(n, n.toLowerCase(), `${cls}.${n}`);
});
