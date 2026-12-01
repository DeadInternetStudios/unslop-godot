/**
 * A path as a script writes it, placed in the project: `res://a/b.gd` as it is, a path such as
 * `../motion.gd` relative to the script that names it (`from` is that script's own `res://` path).
 * Null when the path cannot be placed: a `uid://`, or a relative path from a script with no place.
 */
export function resolveResPath(from, path) {
  if (path.startsWith('res://')) return path;
  if (path.startsWith('uid://') || !from?.startsWith('res://')) return null;
  const parts = from.slice('res://'.length).split('/').slice(0, -1);
  for (const segment of path.split('/')) {
    if (segment === '..') parts.pop();
    else if (segment !== '.' && segment !== '') parts.push(segment);
  }
  return `res://${parts.join('/')}`;
}
