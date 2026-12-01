// A script can name anything `constructor`, `toString` or `__proto__`: JavaScript objects answer
// to those names, and a lookup table that forgets this would find an "entry" that is a function.
// No rule may crash on such a script or print a function where a message belongs.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectGodot, scanFiles } from './harness.mjs';

const NAMES = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString', '__proto__', '__defineGetter__'];

/** One script that uses each name as a variable, a function, a signal, a class, an enum, an annotation, a type, a receiver and a member. */
function script(name) {
  return [
    'extends Node',
    '',
    `signal ${name}_done`,
    `var ${name}_value = 1`,
    `enum ${name}_kind { A, B }`,
    '',
    `class ${name}_inner:`,
    '\tvar x = 1',
    '',
    `func ${name}():`,
    `\treturn ${name}_value`,
    '',
    'func _ready():',
    `\tvar a = ${name}()`,
    `\tvar b = a.${name}`,
    `\tvar c = a.${name}()`,
    `\tvar d = self.${name}`,
    `\tvar e = Input.${name}`,
    `\tvar f = Vector2.${name}`,
    `\tvar g = Time.${name}()`,
    `\tvar h = Mathf.${name}(1)`,
    `\tvar i = KeyCode.${name}`,
    `\tvar j = Debug.${name}`,
    `\tvar k = transform.${name}`,
    `\tvar l = ${name}.x`,
    `\tvar m = ${name}(1, 2).y`,
    `\tvar n: ${name} = null`,
    `\tvar o := ${name}`,
    `\tInput.GetKey(KeyCode.${name})`,
    `\t${name}.${name} = 5`,
    `\tprint(a, b, c, d, e, f, g, h, i, j, k, l, m, n, o)`,
    `\tmatch a:`,
    `\t\t${name}:`,
    '\t\t\tpass',
    `\t${name} += 1`,
    '',
    `@${name}`,
    `var annotated = 1`,
    '',
  ].join('\n');
}

/** The same name where nothing in the script declares it: every lookup goes to the tables of the engine and the rules. */
function undeclared(name) {
  return [
    'extends Node',
    '',
    'func _ready():',
    `\tvar a = ${name}(1)`,
    `\tvar b = ${name}`,
    `\tvar c = ${name}.x`,
    `\tvar d = ${name}.${name}()`,
    `\tvar e: ${name} = null`,
    `\tvar f := ${name}(2)`,
    `\tvar g = [${name}]`,
    '\tprint(a, b, c, d, e, f, g)',
    `\t${name}()`,
    `\tself.${name}()`,
    `\t$${name}.${name}()`,
    `\t${name}[0] = 1`,
    `\tfor ${name}_i in ${name}:`,
    '\t\tpass',
    `\treturn ${name}.${name}.${name}`,
    '',
  ].join('\n');
}

const NO_FUNCTION_TEXT = /=>|\[native code\]|function\s*\(|\bfunction \w+\(/;

for (const [label, make] of [['declared', script], ['undeclared', undeclared]]) {
  for (const name of NAMES) {
    test(`a script with ${label} "${name}" crashes no rule and prints no function`, () => {
      const run = scanFiles({ 'project.godot': projectGodot('4.3'), 'a.gd': make(name) });
      assert.deepEqual(run.internalErrors.map((e) => `${e.rule}: ${e.message}`), []);
      for (const f of run.findings) assert.doesNotMatch(`${f.message} ${f.why ?? ''}`, NO_FUNCTION_TEXT, `${f.id} at line ${f.line}: ${f.message}`);
    });
  }
}

/** Scene and project files name classes, properties, autoloads and input actions in the same way. */
function sceneFiles(name) {
  const project = [
    'config_version=5',
    '',
    '[application]',
    '',
    'config/name="x"',
    'run/main_scene="res://main.tscn"',
    'config/features=PackedStringArray("4.3")',
    '',
    '[autoload]',
    '',
    `${name}="*res://a.gd"`,
    '',
    '[input]',
    '',
    `${name}={`,
    '"deadzone": 0.5,',
    '"events": []',
    '}',
    '',
    '[layer_names]',
    '',
    `2d_physics/layer_1="${name}"`,
    '',
  ].join('\n');
  const scene = [
    '[gd_scene load_steps=2 format=3]',
    '',
    `[ext_resource type="${name}" path="res://a.gd" id="1"]`,
    '',
    `[node name="${name}" type="${name}"]`,
    'script = ExtResource("1")',
    `${name} = 5`,
    `position = Vector2(1, 2)`,
    '',
    `[node name="${name}2" type="Node2D" parent="." groups=["${name}"]]`,
    `${name} = Vector2(1, 2)`,
    '',
    `[node name="${name}3" type="${name}" parent="${name}2"]`,
    '',
    `[connection signal="${name}" from="." to="${name}2" method="${name}"]`,
    '',
  ].join('\n');
  return { 'project.godot': project, 'main.tscn': scene, 'a.gd': `extends Node\n\nfunc ${name}():\n\tget_node("${name}2").${name}()\n\tprint(Input.is_action_pressed("${name}"))\n` };
}

for (const name of NAMES) {
  test(`scenes and project settings that use "${name}" crash no rule and print no function`, () => {
    const run = scanFiles(sceneFiles(name));
    assert.deepEqual(run.internalErrors.map((e) => `${e.rule}: ${e.message}`), []);
    for (const f of run.findings) assert.doesNotMatch(`${f.message} ${f.why ?? ''}`, NO_FUNCTION_TEXT, `${f.id} at ${f.file}:${f.line}: ${f.message}`);
  });
}
