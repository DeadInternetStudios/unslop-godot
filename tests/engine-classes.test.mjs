// The classes a real engine registers, against the facts for its version.
//
// Without an engine these tests hold the comparison to its own rules. With one
// (UNSLOP_ENGINE_TESTS=<binary> node --test tests/engine-classes.test.mjs) the last test has that
// engine list its classes and checks the facts against them.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { NOT_REGISTERED, UNDOCUMENTED, compareClasses, parseClassList } from '../tools/lib/class-compare.mjs';
import { ROOT, lib } from './helpers.mjs';

const posix = process.platform !== 'win32';
const { Facts } = await lib('facts.mjs');
const { findGodotBinaries, makeEmptyProject, plain, resetEngineHealth, runGodot } = await lib('engine/oracle.mjs');
for (const key of ['UNSLOP_GODOT', 'GODOT_BIN', 'GODOT', 'GODOT4']) delete process.env[key];

const facts = (names, target = {}) => ({ classes: Object.fromEntries(names.map((n) => [n, {}])), hasClass: (n) => names.includes(n), target });
const engine = (...names) => new Map(names.map((n) => [n, '']));

test('the class list is read from the probe lines and nothing else', () => {
  const text = ['Godot Engine v4.7.2', 'CLASS|Node|Object', 'CLASS|Object|', 'noise CLASS|Fake|Node', 'CLASS|Bad Name|Node', 'CLASS|Node2D|CanvasItem  ', ''].join('\n');
  assert.deepEqual([...parseClassList(text)], [['Node', 'Object'], ['Object', ''], ['Node2D', 'CanvasItem']]);
  assert.equal(parseClassList('').size, 0);
});

test('a documented class the engine lacks is missing, unless it is not a class to the engine', () => {
  const r = compareClasses(engine('Node'), facts(['Node', 'Camera', 'Vector2', '@GlobalScope', 'TextServerFallback']));
  assert.deepEqual(r.onlyFacts, ['@GlobalScope', 'Camera', 'TextServerFallback', 'Vector2']);
  assert.deepEqual(r.missing, ['Camera']);
  assert.deepEqual(r.extra, []);
});

test('an engine class nobody documented is extra, unless this repository lists it as an internal one', () => {
  const r = compareClasses(engine('Node', 'ThemeContext', 'BrandNewServer'), facts(['Node']));
  assert.deepEqual(r.onlyEngine, ['BrandNewServer', 'ThemeContext']);
  assert.deepEqual(r.extra, ['BrandNewServer']);
  assert.deepEqual(r.missing, []);
});

test('an engine newer than the facts has new classes, so nothing is called extra', () => {
  const r = compareClasses(engine('Node', 'FuzzySearch'), facts(['Node', 'Camera'], { beyond: true }));
  assert.equal(r.beyond, true);
  assert.deepEqual(r.onlyEngine, ['FuzzySearch']);
  assert.deepEqual(r.extra, []);
  assert.deepEqual(r.missing, ['Camera'], 'a documented class is still missing');
});

test('the two lists of known differences share no name and every name in them is real to the facts or the engine', () => {
  assert.deepEqual([...UNDOCUMENTED].filter((n) => NOT_REGISTERED.has(n)), []);
  const newest = Facts.load({});
  const everywhere = new Set(Object.keys(newest.classes));
  for (const name of ['@GDScript', '@GlobalScope', 'Vector2', 'String', 'int', 'Variant', 'TextServerFallback']) assert.ok(everywhere.has(name), `${name} is a documented page`);
  for (const name of UNDOCUMENTED) assert.ok(!newest.hasClass(name), `${name} is not documented, so it is listed as an internal class`);
});

test('the probe prints the classes and instantiates nothing', () => {
  const code = readFileSync(join(ROOT, 'tools', 'probes', 'class-list.gd'), 'utf8').split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
  assert.match(code, /ClassDB\.get_class_list\(\)/);
  assert.doesNotMatch(code, /instantiate|\.new\(|set_script|load\(/);
});

test('with a real engine the facts for its version list the classes it registers', { skip: !posix || !process.env.UNSLOP_ENGINE_TESTS || process.env.UNSLOP_ENGINE_TESTS === '1', timeout: 120_000 }, async () => {
  const binary = process.env.UNSLOP_ENGINE_TESTS;
  const found = findGodotBinaries({ explicit: binary, search: false })[0];
  assert.ok(found, `${binary} is not a Godot binary`);
  const project = makeEmptyProject('classes');
  try {
    resetEngineHealth();
    writeFileSync(join(project.root, 'probe.gd'), readFileSync(join(ROOT, 'tools', 'probes', 'class-list.gd')));
    const run = await runGodot(found.path, ['--path', project.root, '--script', 'res://probe.gd'], { cwd: project.root, timeoutMs: 90_000 });
    assert.ok(!run.crashed && !run.timedOut && !run.refused, 'the engine listed its classes');
    const classes = parseClassList(plain(run.out));
    assert.ok(classes.size > 800, `${found.version} registers ${classes.size} classes`);
    assert.equal(classes.get('Node2D'), 'CanvasItem');
    const r = compareClasses(classes, Facts.load({ target: found.version }));
    assert.deepEqual(r.missing, [], `${found.version}: documented classes the engine does not have`);
    assert.deepEqual(r.extra, [], `${found.version}: classes the engine has and nobody documented`);
  } finally {
    project.cleanup();
  }
});
