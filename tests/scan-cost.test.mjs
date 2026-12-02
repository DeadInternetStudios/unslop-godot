// A scan reads through the project's list of files a fixed number of times, not once per script.
// A rule that asked "is there a .cs file?" for every script took 32 of the 38 seconds a scan of a
// project with 10,176 scripts needed, and the work grew with scripts times files.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectGodot, withProject } from './harness.mjs';
import { lib } from './helpers.mjs';

const { scanProject } = await lib('engine/scan.mjs');

const WALKS = new Set(['some', 'filter', 'find', 'forEach', 'map', 'every', 'indexOf', 'includes', 'slice', 'flatMap', 'reduce', Symbol.iterator]);

/** A project with `n` scripts, `n` scenes, `n` resources and `n` shaders, and how often a scan of it walks the whole file list. */
function walksFor(n) {
  const files = { 'project.godot': projectGodot('4.3') };
  for (let i = 0; i < n; i++) {
    files[`s${i}.gd`] = `extends Node2D\n\nvar speed := ${i}\n\n\nfunc _ready() -> void:\n\tvar n = $Child${i}\n\tn.visible = true\n\tposition += Vector2(speed, 0)\n`;
    files[`s${i}.tscn`] = `[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://s${i}.gd" id="1_a"]\n\n[node name="Main" type="Node2D"]\nscript = ExtResource("1_a")\n\n[node name="Child${i}" type="Sprite2D" parent="."]\n\n[connection signal="ready" from="." to="." method="_ready"]\n`;
    files[`r${i}.tres`] = '[gd_resource type="Resource" format=3]\n\n[resource]\n';
    files[`h${i}.gdshader`] = 'shader_type canvas_item;\n\nvoid fragment() {\n\tCOLOR = vec4(1.0);\n}\n';
  }
  const walks = {};
  withProject(files, (project) => {
    project.allFiles = new Proxy(project.allFiles, {
      get(target, key) {
        if (WALKS.has(key)) walks[String(key)] = (walks[String(key)] ?? 0) + 1;
        const value = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    scanProject(project);
  });
  return walks;
}

test('a scan walks the file list as often for forty files of each kind as for five', () => {
  const few = walksFor(5);
  const many = walksFor(40);
  assert.ok(Object.values(few).some((n) => n > 0), 'the counter sees the scan read the list');
  assert.deepEqual(many, few);
});
