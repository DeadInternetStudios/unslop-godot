import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { FIXTURES, lib } from './helpers.mjs';
import { loadFixture, projectGodot, withProject } from './harness.mjs';

const { scanProject } = await lib('engine/scan.mjs');
const { findingJson } = await lib('schema.mjs');

function calls(version, source) {
  return withProject({ 'project.godot': projectGodot(version), 'calls.gd': source }, (project) => {
    const { findings, internalErrors } = scanProject(project, { only: ['A002'] });
    assert.deepEqual(internalErrors, []);
    return findings.map(findingJson);
  });
}

test('A002 locates the actual 4.8 signature even when the name already exists in 4.7', () => {
  const { files } = loadFixture(join(FIXTURES, 'rules/A002/bad-version.gd'));
  const src = files['bad-version.gd'];
  const hits = calls('4.7', src);
  assert.deepEqual(hits.map(({ version_context: v }) => [v.call, v.got, v.expected.max, v.matching_signature?.max]), [
    ['get_display_safe_area', 1, 0, 1],
    ['get_display_cutouts', 1, 0, 1],
    ['generate_mipmaps', 2, 1, 3],
    ['generate_mipmaps', 3, 1, 3],
    ['reset_bone_pose', 2, 1, 2],
  ]);
  for (const f of hits) {
    const match = f.version_context.matching_signature;
    assert.equal(match.godot, '4.8');
    assert.match(f.message, /4\.8/);
    assert.ok(f.fix.recipe.includes(match.signature));
    assert.doesNotMatch(f.fix.recipe, /Drop the last/);
    assert.equal(f.fix.edits, null);
    assert.equal(f.docs.length, 2);
    assert.match(f.docs[0], /en\/4\.7\//);
    assert.match(f.docs[1], /en\/4\.8\//);
  }
  assert.match(hits[0].fix.recipe, /screen/);
  assert.match(hits[2].fix.recipe, /preserve_alpha_test_coverage.*alpha_test_threshold/);
  assert.deepEqual(calls('4.8', src), []);
});

test('release boundaries come from the method, including earlier changes and removed arguments', () => {
  const src = 'extends Node\nfunc test():\n\tInput.vibrate_handheld(100, 0.8)\n';
  const [added] = calls('4.2', src);
  assert.equal(added.version_context.matching_signature.godot, '4.3');
  assert.match(added.fix.recipe, /amplitude/);
  assert.deepEqual(calls('4.3', src), []);
  const old = 'extends Node\nfunc read_file(f: FileAccess):\n\tprint(f.get_as_text(false))\n';
  const [removed] = calls('4.8', old);
  assert.equal(removed.version_context.matching_signature.godot, '4.5.2');
  assert.match(removed.fix.recipe, /skip_cr/);
  assert.deepEqual(calls('4.5', old), []);
});

test('no version hint for script lookalikes, unknown methods or counts no release accepts', () => {
  const hits = calls('4.7', `extends Node

func get_display_safe_area():
	pass

func test(image: Image, rig: Skeleton3D, unknown):
	get_display_safe_area(0)
	self.get_display_safe_area(0)
	unknown.get_display_safe_area(0)
	DisplayServer.get_display_safe_area(0, 1)
	image.generate_mipmaps(false, true, 0.5, 1)
	rig.reset_bone_pose()
`);
  assert.equal(hits.length, 5);
  for (const hit of hits) {
    assert.equal(hit.version_context.matching_signature, undefined);
    assert.doesNotMatch(hit.message + hit.fix.recipe, /4\.8/);
  }
});
