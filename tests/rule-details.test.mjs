// Behaviour of single rules that a fixture line cannot show: severity, wording, guesses about nodes.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectGodot, scanFiles } from './harness.mjs';

const scan = (src, godot = '4.3') => scanFiles({ 'project.godot': projectGodot(godot), 'a.gd': src }).findings;

test('D001: a fixed step in _process follows the frame rate; in _physics_process only the tick rate', () => {
  const src = ['extends Node2D', '', 'func _process(_d):', '\tposition.x += 2', '', 'func _physics_process(_d):', '\tposition.y += 2', ''].join('\n');
  const [frame, tick] = scan(src).filter((f) => f.id === 'D001');
  assert.equal(frame.severity, 'warning');
  assert.match(frame.message, /every frame, so it runs faster at higher frame rates/);
  assert.equal(tick.severity, 'advisory');
  assert.match(tick.message, /every physics tick.*tick rate/);
  assert.match(tick.fix.note, /60 ticks.*any other tick rate/);
});

test('R001: a node reached by path is taken for an Area when it is given a monitoring flag', () => {
  const src = [
    'extends Node2D',
    '',
    'func _on_pickup_body_entered(body):',
    '\t$Pickup.monitoring = false',
    '\tget_node("Pickup").monitorable = false',
    '\tbody.queue_free()',
    '',
  ].join('\n');
  const found = scan(src).filter((f) => f.id === 'R001');
  assert.deepEqual(found.map((f) => f.line), [4, 5]);
  assert.equal(found[0].fix.edits[0].text, '$Pickup.set_deferred("monitoring", false)');
});

test('R001: a typed node that has no such property is left alone', () => {
  const src = [
    'extends Node2D',
    '',
    '@onready var label: Label = $Label',
    '',
    'func _on_pickup_body_entered(body):',
    '\tlabel.visible = false',
    '\tlabel.monitoring = false',
    '',
  ].join('\n');
  assert.deepEqual(scan(src).filter((f) => f.id === 'R001'), []);
});
