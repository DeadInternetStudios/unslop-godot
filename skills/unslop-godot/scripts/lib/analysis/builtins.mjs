// What the checker knows about GDScript's built-in value types without asking
// the facts: which ones can never be subclassed, how operators combine them,
// and what a few engine calls return that the class reference leaves open.

import { dict } from '../util/dict.mjs';

/** Value types. A member that is missing on one of these is missing for good: nothing can add it. */
export const VALUE_TYPES = new Set([
  'bool', 'int', 'float', 'String', 'StringName', 'NodePath',
  'Vector2', 'Vector2i', 'Vector3', 'Vector3i', 'Vector4', 'Vector4i',
  'Rect2', 'Rect2i', 'Transform2D', 'Transform3D', 'Basis', 'Quaternion', 'AABB', 'Plane', 'Projection', 'Color',
  'RID', 'Callable', 'Signal', 'Array', 'Dictionary',
  'PackedByteArray', 'PackedInt32Array', 'PackedInt64Array', 'PackedFloat32Array', 'PackedFloat64Array',
  'PackedStringArray', 'PackedVector2Array', 'PackedVector3Array', 'PackedVector4Array', 'PackedColorArray',
]);

export const NUMERIC = new Set(['int', 'float']);

const VEC = ['Vector2', 'Vector2i', 'Vector3', 'Vector3i', 'Vector4', 'Vector4i'];

/** Element type of a packed array, or of a typed `Array[T]`. */
export const PACKED_ELEMENT = dict({
  PackedByteArray: 'int', PackedInt32Array: 'int', PackedInt64Array: 'int',
  PackedFloat32Array: 'float', PackedFloat64Array: 'float',
  PackedStringArray: 'String', PackedVector2Array: 'Vector2', PackedVector3Array: 'Vector3',
  PackedVector4Array: 'Vector4', PackedColorArray: 'Color',
});

export function arrayElement(type) {
  const m = /^Array\[(.+)\]$/.exec(type ?? '');
  return m ? m[1] : null;
}

/** Result type of `left op right`, or null when unknown. */
export function binaryType(op, left, right) {
  if (!left || !right) {
    if (['==', '!=', '<', '>', '<=', '>=', 'and', 'or', '&&', '||', 'in', 'not in'].includes(op)) return 'bool';
    return null;
  }
  if (['==', '!=', '<', '>', '<=', '>=', 'and', 'or', '&&', '||', 'in', 'not in'].includes(op)) return 'bool';
  if (NUMERIC.has(left) && NUMERIC.has(right)) {
    if (op === '/' || op === '*' || op === '+' || op === '-' || op === '%' || op === '**') return left === 'int' && right === 'int' ? 'int' : 'float';
    if (['&', '|', '^', '<<', '>>'].includes(op)) return 'int';
    return null;
  }
  if (VEC.includes(left)) {
    const intVec = left.endsWith('i');
    if (right === left && ['+', '-', '*', '/', '%'].includes(op)) return left;
    if (NUMERIC.has(right) && ['*', '/', '%'].includes(op)) return left;
    if (!intVec && VEC.includes(right) && right.endsWith('i') && right.slice(0, -1) === left && ['+', '-', '*', '/'].includes(op)) return left;
    return null;
  }
  if (NUMERIC.has(left) && VEC.includes(right) && op === '*') return right;
  if (left === 'String' && (op === '+' || op === '%')) return 'String';
  if (left === 'StringName' && op === '+') return 'String';
  if (left === 'Color') {
    if ((right === 'Color' || NUMERIC.has(right)) && ['+', '-', '*', '/'].includes(op)) return 'Color';
    return null;
  }
  if (left === 'Transform2D' && op === '*') return right === 'Vector2' ? 'Vector2' : right === 'Transform2D' ? 'Transform2D' : right === 'Rect2' ? 'Rect2' : null;
  if (left === 'Transform3D' && op === '*') return right === 'Vector3' ? 'Vector3' : right === 'Transform3D' ? 'Transform3D' : right === 'AABB' ? 'AABB' : null;
  if (left === 'Basis' && op === '*') return right === 'Vector3' ? 'Vector3' : right === 'Basis' ? 'Basis' : null;
  if (left === 'Quaternion' && op === '*') return right === 'Vector3' ? 'Vector3' : right === 'Quaternion' ? 'Quaternion' : null;
  if (left === 'Array' && op === '+' && right === 'Array') return 'Array';
  if (left === right && VALUE_TYPES.has(left) && ['+', '-', '*', '/'].includes(op) && left.startsWith('Packed') && op === '+') return left;
  return null;
}

/** Types that GDScript can construct by calling their name: `Vector2(1, 2)`, `int(x)`, `Color.html("f00")`. */
export const CONSTRUCTIBLE = new Set([...VALUE_TYPES]);

/**
 * Engine and language calls whose result type the class reference leaves as
 * Variant or a base class but which is certain at the call site.
 */
export const SPECIAL_CALLS = dict({
  // global functions
  preload: 'Resource', load: 'Resource',
  len: 'int', range: 'Array', str: 'String', int: 'int', float: 'float', bool: 'bool', typeof: 'int',
  // type-name constructors that return their own type are handled by the caller
});

export const UTILITY_RETURNS = dict({
  randf: 'float', randi: 'int', randf_range: 'float', randi_range: 'int', randfn: 'float',
  sin: 'float', cos: 'float', tan: 'float', sqrt: 'float', pow: 'float', abs: null, floor: null, ceil: null, round: null,
  clamp: null, lerp: null, min: null, max: null, sign: null, snapped: null,
  lerp_angle: 'float', move_toward: 'float', deg_to_rad: 'float', rad_to_deg: 'float', is_equal_approx: 'bool',
  is_zero_approx: 'bool', is_instance_valid: 'bool', is_nan: 'bool', is_inf: 'bool',
  str: 'String', len: 'int', get_stack: 'Array',
});
