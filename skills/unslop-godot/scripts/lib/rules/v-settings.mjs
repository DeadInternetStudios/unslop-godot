// ProjectSettings accepts arbitrary names. Only date a setting when the name
// belongs to a documented engine feature in a later release. An action can
// always be user-defined, even if a future version supplies it by default.
import { defineRule } from './registry.mjs';
import { backtick, classDocsUrl } from './util.mjs';

defineRule({
  id: 'V021',
  family: 'V',
  title: 'Project setting for a newer Godot release',
  severity: 'warning',
  confidence: 'medium',
  tier: 'manual',
  needsProject: true,
  needsConfig: true,
  languages: ['project'],
  summary: 'A project.godot key, including a feature override such as .mobile, configures an engine feature documented only in a later release.',
  why: 'Godot stores custom settings, so a newer key can survive a save and still have no effect on the engine. A project script or plugin can read it independently. Check the target engine before relying on the setting.',
  checkProject(scan, rule) {
    const { config, configFile, facts } = scan.project;
    if (config.isGodot3 || !facts.target.known || facts.index === facts.versions.length - 1) return;
    for (const [section, entries] of config.cfg.sections) {
      if (section === 'input') continue;
      for (const [key, { line }] of entries) {
        const setting = section + '/' + key.split('.')[0];
        // Godot Jolt supplied these before it shipped in the engine. The
        // official 4.3 physics tests already set the extension's limits.
        if (setting.startsWith('physics/jolt_physics_3d/')) continue;
        if (!Object.hasOwn(facts.classes.ProjectSettings.p, setting) || facts.resolve('ProjectSettings', setting)) continue;
        const h = facts.history('ProjectSettings.' + setting);
        if (!h.known || h.firstIndex <= facts.index || h.keptOnly) continue;
        const s = configFile.lineStarts[line - 1] + configFile.lineText(line).indexOf(key);
        scan.context(configFile).report(rule, {
          s, e: s + key.length,
          message: `${backtick(setting)} first appears in the Godot ${h.addedIn} settings. This project targets ${facts.target.label}.`,
          fix: { note: `Check what reads this key. If the project must run on ${facts.target.label}, provide a fallback for that version. Keep keys used by scripts or newer builds.` },
          facts: { setting, addedIn: h.addedIn, target: facts.target.label },
          docs: [classDocsUrl(h.addedIn, 'ProjectSettings', 'class-projectsettings-property-' + setting.replaceAll(/[_/]/g, '-'))],
        });
      }
    }
  },
});
