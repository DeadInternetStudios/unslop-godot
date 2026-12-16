// V010 and V011 for types Godot creates and properties it sets while loading .tscn and .tres.
// tools/probes/scene-version.gd: 4.7.2 makes a plain Node for Trail3D, refuses VisualShaderGroup
// and silently drops Label.resize_font_to_fit and theme sounds. All load on 4.8.
import { refOf } from '../project/scene.mjs';
import { backtick, classDocsUrl } from './util.mjs';

// A script may supply a property missing from the native class. Only rule that out when the
// attached script and its whole inheritance chain are known and have no dynamic properties.
function scriptMaySupply(ctx, block, key) {
  const script = block.props.get('script');
  if (!script || script.raw === 'null') return false;
  const ref = refOf(script.raw);
  if (ref?.ref !== 'ExtResource') return true;
  const ext = ctx.file.parsed.extResources.get(ref.id);
  const model = ctx.project.scripts.get(ext?.path)?.model;
  if (!model || ctx.resolver.hasDynamicMembers(model)) return true;
  const hit = ctx.resolver.lookupMember(model, key);
  return !hit.complete || hit.source === 'script';
}

function missingProperty(ctx, cls, key) {
  // Sound items are dynamic keys. Date each from the API that sets it, not from an
  // individual theme item's name (which can be user-defined).
  if (/^theme_override_sounds\/[^/]+$/.test(key) && ctx.facts.isSubclassOf(cls, 'Control')) {
    return ctx.scan.memo('sound:control', () => ctx.facts.history('Control.add_theme_sound_override'));
  }
  if (/^[^/]+\/sounds\/[^/]+$/.test(key) && ctx.facts.isSubclassOf(cls, 'Theme')) {
    return ctx.scan.memo('sound:theme', () => ctx.facts.history('Theme.set_sound'));
  }
  // Internal storage (AnimationLibrary._data, PackedScene._bundled) can disappear from the
  // class reference and remain valid on disk. Likewise skip indexed data and theme overrides.
  if (!/^[a-zA-Z]\w*$/.test(key)) return null;
  const symbol = `${cls}.${key}`;
  return ctx.scan.memo(`stored:${symbol}`, () => {
    if (ctx.facts.resolve(cls, key)) return null;
    const h = ctx.facts.history(symbol);
    return h.kind === 'property' && !h.keptOnly ? h : null;
  });
}

function collect(ctx) {
  const { facts, project } = ctx;
  const { parsed } = ctx.file;
  const refs = [];
  if (!parsed.header || project.target.source === 'godot3' || !facts.target.known) return refs;
  for (const block of parsed.blocks) {
    // ext_resource types are loader hints. A node instance with no explicit type can inherit a script.
    if (!['node', 'sub_resource', 'gd_resource'].includes(block.tag)) continue;
    const at = block.attrs.get('type');
    const cls = at?.value;
    if (typeof cls !== 'string' || !facts.classes[cls]) continue;
    const base = block.tag === 'node' ? 'Node' : 'Resource';
    if (!facts.hasClass(cls)) {
      if (project.classNames.has(cls) || facts.compatClass(cls) || project.missingPlugins.length) continue;
      // A GDExtension can register a class invisibly. For C# the project indexes identifiers,
      // so an unrelated .cs file need not hide every incompatible node in a game.
      if (project.hasForeignCode && (project.declared.has(cls) || ctx.scan.memo('stored:extensions', () => project.filesWithExtension('.gdextension').length))) continue;
      const h = ctx.scan.memo(`stored:class:${cls}`, () => facts.history(cls));
      if (h.known && facts.isSubclassOf(cls, base, h.lastIndex)) refs.push({ h, base, at });
      continue; // each property on an unavailable class would only repeat its finding
    }
    const body = block.tag === 'gd_resource' ? parsed.resource : block;
    if (!body || !facts.isSubclassOf(cls, base)) continue;
    for (const [key, prop] of body.props) {
      const h = missingProperty(ctx, cls, key);
      if (!h?.known || h.presentAtTarget || scriptMaySupply(ctx, body, key)) continue;
      // Some old files keep Godot 3 properties whose names later reappeared in Godot 4
      // (Environment.fog_depth_begin). That does not date the property to the newer version.
      if (parsed.format === 2 && facts.godot3?.member(cls, key)) continue;
      const s = ctx.file.src.indexOf(key, prop.keyS);
      refs.push({ h, base, key, at: { s, e: s + key.length } });
    }
  }
  return refs;
}

export function checkSceneVersion(ctx, rule) {
  const target = ctx.target.label;
  for (const { h, base, key, at } of (ctx._storedRefs ??= collect(ctx))) {
    const added = h.firstIndex > ctx.facts.index;
    if (rule.id === 'V010' && !added) continue;
    if (rule.id === 'V011' && h.lastIndex >= ctx.facts.index) continue;
    const sound = h.kind === 'method';
    const change = added ? `added in Godot ${h.addedIn}` : `removed in Godot ${h.removedIn}`;
    const consequence = key ? 'Loading the file can silently drop this value.'
      : base === 'Node' ? 'The scene can load with a placeholder in place of this node.' : 'The resource may fail to load.';
    const note = key
      ? `Check the stored value in Godot ${target} and use a property available there. Preserve the original value until you verify the result.`
      : `Use a ${base} type available in ${target} and check its saved properties and script.`;
    ctx.report(rule, {
      node: at,
      severity: key ? 'warning' : 'error',
      message: sound
        ? `Theme sound ${backtick(key)} needs Godot ${h.addedIn}. This project targets ${target}, where the sound will be silent.`
        : `${backtick(h.symbol)} was ${change}. This project targets ${target}. ${consequence}`,
      fix: { tier: 'manual', note: sound ? 'Use an AudioStreamPlayer on the matching UI event. Keep only one playback path when upgrading.' : note },
      facts: { symbol: h.symbol, target, ...(key ? { property: key } : {}), ...(added ? { addedIn: h.addedIn } : { removedIn: h.removedIn, lastVersion: h.removedAfter }) },
      docs: [classDocsUrl(added ? h.addedIn : h.removedAfter, h.owner ?? h.symbol.split('.')[0])],
    });
  }
}
