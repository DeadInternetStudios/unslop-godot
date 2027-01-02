/**
 * A path as a script writes it, placed in the project: `res://a/b.gd` as it is, a path such as
 * `../motion.gd` relative to the script that names it (`from` is that script's own `res://` path).
 * `.` and `..` segments are resolved, so the answer is the `res://` path the project indexes
 * files by. Null when the path cannot be placed: a `uid://`, a relative path from a script with
 * no place, or a path that climbs above the project root, which names no file of the project
 * and must not be clamped onto a different file inside it.
 */
export function resolveResPath(from, path) {
  if (path.startsWith('uid://')) return null;
  let parts;
  let rest;
  if (path.startsWith('res://')) {
    parts = [];
    rest = path.slice('res://'.length);
  } else if (from?.startsWith('res://')) {
    parts = from.slice('res://'.length).split('/').slice(0, -1);
    rest = path;
  } else {
    return null;
  }
  for (const segment of rest.split('/')) {
    if (segment === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else if (segment !== '.' && segment !== '') parts.push(segment);
  }
  const placed = `res://${parts.join('/')}`;
  return rest.endsWith('/') && parts.length ? `${placed}/` : placed;
}
