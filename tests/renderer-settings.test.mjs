import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectGodot, withProject } from './harness.mjs';
import { lib } from './helpers.mjs';

const { scanProject } = await lib('engine/scan.mjs');
const gl = 'renderer/rendering_method="gl_compatibility"';
const on = 'textures/streaming/enabled=true';

function scan(settings, { version = '4.8', extra = {}, config = projectGodot(version) } = {}) {
  const files = { 'project.godot': `${config}\n[rendering]\n${settings.join('\n')}\n`, ...extra };
  return withProject(files, (project) => {
    const result = scanProject(project, { only: ['P004', 'V021'] });
    assert.deepEqual(result.internalErrors, []);
    return result.findings;
  });
}

test('P004 checks renderer settings only when the target supports streaming', () => {
  assert.deepEqual(scan([gl, on], { version: '4.7' }).map((f) => f.id), ['V021']);
  assert.deepEqual(scan([gl, 'textures/streaming/enabled=false']), []);
  const config = 'config_version=5\n[application]\nconfig/features=PackedStringArray("4.8", "GL Compatibility")\n';
  assert.deepEqual(scan([on], { config }), []);
  assert.deepEqual(scan([on, 'renderer/rendering_method="mobile"']), []);
  assert.deepEqual(scan([on, 'renderer/rendering_method="forward_plus"']), []);
  const [hit] = scan([gl, '  ' + on + ' ; reference']);
  assert.equal(hit.id, 'P004');
  assert.equal(hit.col, 3);
  assert.equal(hit.fix.edits, undefined);
  assert.deepEqual(hit.facts.platforms, ['Windows', 'macOS', 'Linux', 'BSD']);
});

test('P004 pairs the effective renderer with streaming for each feature set and groups by enabling line', () => {
  const hits = scan([
    gl, 'renderer/rendering_method.mobile="gl_compatibility"',
    on, 'textures/streaming/enabled.windows=false', 'textures/streaming/enabled.android=false',
    'textures/streaming/enabled.web=true',
  ]);
  assert.deepEqual(hits.map((f) => f.facts.platforms), [['macOS', 'Linux', 'BSD', 'iOS'], ['Web']]);
  assert.equal(hits[1].facts.setting, 'rendering/textures/streaming/enabled.web');
  assert.deepEqual(scan([gl, on, 'textures/streaming/enabled.pc=false']), []);
});

test('P004 respects first-match priority between mobile and Android overrides', () => {
  const off = 'textures/streaming/enabled.mobile=false';
  const android = 'textures/streaming/enabled.android=true';
  const renderer = 'renderer/rendering_method.mobile="gl_compatibility"';
  assert.deepEqual(scan([renderer, off, android]), []);
  assert.deepEqual(scan([renderer, android, off])[0].facts.platforms, ['Android']);
});

test('P004 leaves ambiguous profiles and broken configurations alone', () => {
  assert.deepEqual(scan([gl, on, 'textures/streaming/enabled.demo=false']), []);
  assert.deepEqual(scan([gl, on], { extra: { 'override.cfg': '[rendering]\ntextures/streaming/enabled=false\n' } }), []);
  assert.deepEqual(scan([gl, on, '[broken']), []);
});
