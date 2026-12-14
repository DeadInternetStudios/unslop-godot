// What a real engine registers, against what the facts list for its version.
//
// The facts come from the class reference, and the reference is written by hand. This puts the
// engine's own list of classes next to it. Two differences are expected and listed here, each
// measured on 4.2.2, 4.4.1, 4.6.3, 4.7.2 and 4.8 (docs/phase0.md section 6b):
//
//   NOT_REGISTERED  names the reference documents and the engine does not register: the Variant
//                   types (they are not classes to ClassDB), two pages that exist only to document
//                   the GDScript functions and the global constants, and the classes of builds
//                   this one is not (C#, a text server the official builds leave out, and the
//                   visionOS XR interface, which only the visionOS build registers).
//   UNDOCUMENTED    classes the engine registers and the reference never documented: internals
//                   and servers that a script has no use for.

const VARIANT_TYPES = [
  'AABB', 'Array', 'Basis', 'Callable', 'Color', 'Dictionary', 'NodePath', 'PackedByteArray', 'PackedColorArray',
  'PackedFloat32Array', 'PackedFloat64Array', 'PackedInt32Array', 'PackedInt64Array', 'PackedStringArray',
  'PackedVector2Array', 'PackedVector3Array', 'PackedVector4Array', 'Plane', 'Projection', 'Quaternion', 'RID',
  'Rect2', 'Rect2i', 'Signal', 'String', 'StringName', 'Transform2D', 'Transform3D', 'Variant', 'Vector2', 'Vector2i',
  'Vector3', 'Vector3i', 'Vector4', 'Vector4i', 'bool', 'float', 'int',
];

export const NOT_REGISTERED = new Set([...VARIANT_TYPES, '@GDScript', '@GlobalScope', 'CSharpScript', 'GodotSharp', 'TextServerFallback', 'VisionOSXRInterface']);

export const UNDOCUMENTED = new Set([
  'GDScriptEditorTranslationParserPlugin', 'GDScriptFunctionState', 'GDScriptNativeClass', 'GLTFDocumentExtensionPhysics',
  'GLTFDocumentExtensionTextureKTX', 'GLTFDocumentExtensionTextureWebP', 'GodotNavigationServer2D', 'GodotPhysicsServer2D',
  'GodotPhysicsServer3D', 'IPUnix', 'MovieWriterMJPEG', 'MovieWriterOGV', 'MovieWriterPNGWAV', 'ResourceFormatImporterSaver',
  'SceneCacheInterface', 'SceneRPCInterface', 'SceneReplicationInterface', 'ShaderGraph', 'ThemeContext',
]);

/** The classes a run of tools/probes/class-list.gd printed: `CLASS|Name|Parent` lines, as a map of name to parent. */
export function parseClassList(text) {
  const out = new Map();
  for (const line of String(text).split('\n')) {
    const m = /^CLASS\|([^|\s]+)\|(\S*)\s*$/.exec(line);
    if (m) out.set(m[1], m[2]);
  }
  return out;
}

/**
 * Put the engine's classes beside the facts' (a Facts object loaded for the engine's version).
 * `missing` is a documented class the engine does not have, and `extra` a class the engine has that the
 * reference never documented and this file does not list. Both empty means the two agree.
 * For an engine newer than the facts every class the facts lack is new, so `extra` says nothing and is left empty.
 */
export function compareClasses(engineClasses, facts) {
  const documented = Object.keys(facts.classes).filter((name) => facts.hasClass(name));
  const registered = new Set(engineClasses.keys());
  const beyond = !!facts.target.beyond;
  const onlyEngine = [...registered].filter((name) => !facts.hasClass(name)).sort();
  const onlyFacts = documented.filter((name) => !registered.has(name)).sort();
  return {
    engine: registered.size,
    facts: documented.length,
    beyond,
    onlyEngine,
    onlyFacts,
    extra: beyond ? [] : onlyEngine.filter((name) => !UNDOCUMENTED.has(name)),
    missing: onlyFacts.filter((name) => !NOT_REGISTERED.has(name)),
  };
}
