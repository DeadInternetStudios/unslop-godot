// Godot 4.8 scene/resources/streamed_texture.cpp forces mip 0 with gl_compatibility.
// tools/probes/streaming-overrides.gd reproduced the startup warning on 4.8,
// and no warning with Mobile or with streaming disabled for .pc.
import { defineRule } from './registry.mjs';
import { docsUrl, joinList } from './util.mjs';

const METHOD = 'renderer/rendering_method';
const ENABLED = 'textures/streaming/enabled';
const profiles = {
  Windows: ['pc', 'windows'], macOS: ['pc', 'macos'],
  Linux: ['pc', 'linuxbsd', 'linux'], BSD: ['pc', 'linuxbsd', 'bsd'],
  Android: ['mobile', 'android'], iOS: ['mobile', 'ios'], Web: ['web'],
};
const knownTags = new Set(Object.values(profiles).flat());

// ProjectSettings::get_setting_with_override takes the first matching override in
// file order. Built-in .mobile and .web defaults precede the base renderer setting.
function selected(settings, name, tags) {
  const match = settings.find((s) => s.name === name && s.tags.some((t) => tags.includes(t)));
  if (match) return match;
  if (name === METHOD && tags.includes('mobile')) return { raw: '"mobile"' };
  if (name === METHOD && tags.includes('web')) return { raw: '"gl_compatibility"' };
  return settings.find((s) => s.key === name);
}

defineRule({
  id: 'P004',
  family: 'P',
  title: 'Texture streaming enabled with the Compatibility renderer',
  severity: 'advisory',
  confidence: 'context',
  tier: 'manual',
  needsProject: true,
  needsConfig: true,
  languages: ['project'],
  summary: 'The same platform settings select GL Compatibility and turn on texture streaming.',
  why: 'Godot 4.8 streams texture mipmaps only with Forward+ or Mobile. Compatibility loads streamed textures at full resolution, so the streaming budget cannot limit their memory use.\n\nThe scan compares desktop and mobile settings and explicit Web overrides. Custom feature tags, a separate settings override file and renderer fallback can change the result. Check RenderingServer.get_current_rendering_method() on the target device.',
  checkProject(scan, rule) {
    const { project } = scan;
    const { config, configFile, facts } = project;
    if (config.isGodot3 || !facts.target.known || !facts.resolve('ProjectSettings', 'rendering/' + ENABLED)) return;

    const settings = [];
    for (const [key, { raw, line }] of config.cfg.sections.get('rendering') ?? []) {
      const [name, ...tags] = key.split('.');
      if (name !== METHOD && name !== ENABLED) continue;
      if (tags.some((tag) => !knownTags.has(tag))) return; // Cannot resolve a custom build profile.
      settings.push({ key, name, tags, raw: raw.split(';')[0].trim(), line });
    }
    if (!settings.some((s) => s.name === ENABLED && s.raw === 'true')) return;
    if (config.setting('application', 'config/disable_project_settings_override') !== 'true') {
      const custom = config.setting('application', 'config/project_settings_override');
      if (project.assets.hasFile('res://override.cfg') || (custom && custom !== '""')) return;
    }

    const sites = new Map();
    for (const [platform, tags] of Object.entries(profiles)) {
      // Every project has a built-in .web renderer override. Only mention Web if the project mentions it.
      if (platform === 'Web' && !settings.some((s) => s.tags.includes('web'))) continue;
      const enabled = selected(settings, ENABLED, tags);
      const renderer = selected(settings, METHOD, tags);
      if (enabled?.raw !== 'true' || renderer?.raw !== '"gl_compatibility"') continue;
      if (!sites.has(enabled)) sites.set(enabled, []);
      sites.get(enabled).push(platform);
    }
    for (const [{ key, line }, platforms] of sites) {
      const s = configFile.lineStarts[line - 1] + configFile.lineText(line).indexOf(key);
      scan.context(configFile).report(rule, {
        s, e: s + key.length,
        message: `The settings for ${joinList(platforms)} enable texture streaming with \`gl_compatibility\`, which ignores it.`,
        fix: { note: 'Disable streaming for Compatibility builds with a feature override. For builds that need streaming, check that the device supports Forward+ or Mobile and import the 3D textures with the Texture2D Streamed importer.' },
        facts: { setting: 'rendering/' + key, renderer: 'gl_compatibility', platforms },
        docs: [docsUrl('4.8', 'tutorials/rendering/texture_streaming.html'), docsUrl('4.8', 'tutorials/export/feature_tags.html#overriding-project-settings')],
      });
    }
  },
});
