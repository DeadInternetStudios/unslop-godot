/**
 * A lookup table with no prototype. A table that a script's own names are looked up in has to
 * be one: `constructor`, `toString` and `valueOf` are names like any other in GDScript, and a
 * plain object would answer to them with a function.
 */
export function dict(entries) {
  return Object.assign(Object.create(null), entries);
}
