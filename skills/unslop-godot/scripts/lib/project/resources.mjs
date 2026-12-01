// What a resource written in a scene file is: the one object every copy of the scene gets.
//
// A scene writes a resource in two ways: built into the scene (`SubResource("id")`, a
// `[sub_resource]` block of the same file) or as a file (`ExtResource("id")`, usually a .tres).
// Either way the engine makes the object once and each copy of the scene points at it, unless the
// resource asks for its own copy in each scene with `resource_local_to_scene = true`.

import { decodeValue } from './scene.mjs';

const isTrue = (block, key) => block?.props.get(key)?.raw === 'true';

/**
 * What a property value of a scene (`SubResource("a")` or `ExtResource("1_b")`, as written in
 * `sceneRes`) points to: `{ key, type, className, local, builtIn, path }`.
 *   key        the same for every value that points at the same object
 *   type       the resource's class as the file says it ("ShaderMaterial"); null when it cannot be told
 *   className  the script class of a custom resource (`script_class` in a .tres), or null
 *   local      true when the resource asks for a copy in each scene (resource_local_to_scene),
 *              false when it does not, null when it cannot be read (a binary .res, a missing file)
 *   builtIn    true when the resource is part of the scene file itself
 * Null when the value is not a resource reference.
 */
export function resourceBehind(project, sceneRes, raw) {
  const ref = decodeValue(raw);
  if (!ref || typeof ref !== 'object' || !ref.ref) return null;
  const scene = project.scenes.get(sceneRes);
  if (!scene) return null;
  const { parsed } = scene;
  if (ref.ref === 'SubResource') {
    const sub = parsed.subResources.get(ref.id);
    if (!sub) return null;
    return { key: `${sceneRes}#${ref.id}`, type: sub.type, className: null, local: isTrue(sub.block, 'resource_local_to_scene'), builtIn: true, path: sceneRes };
  }
  const ext = parsed.extResources.get(ref.id);
  if (!ext?.path) return null;
  const file = project.scenes.get(ext.path);
  if (!file || file.isScene || !file.parsed.resource) return { key: ext.path, type: ext.type, className: null, local: null, builtIn: false, path: ext.path };
  const header = file.parsed.header?.attrs;
  return {
    key: ext.path,
    type: header?.get('type')?.value ?? ext.type,
    className: header?.get('script_class')?.value ?? null,
    local: isTrue(file.parsed.resource, 'resource_local_to_scene'),
    builtIn: false,
    path: ext.path,
  };
}
