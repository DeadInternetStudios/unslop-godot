// Text edits: a list of { start, end, text } over one source string.
//
// A fix is a group of edits that only make sense together (rename a class AND its
// import line). A group applies whole or not at all.

/** Apply non-overlapping edits. Offsets refer to the original text. */
export function applyEdits(text, edits) {
  const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
  let out = text;
  for (const e of sorted) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

/** The range a group of edits covers. */
export function groupRange(edits) {
  let start = Infinity;
  let end = -Infinity;
  for (const e of edits) {
    if (e.start < start) start = e.start;
    if (e.end > end) end = e.end;
  }
  return { start, end };
}

/** Edits inside one group must be well formed and must not touch each other. */
export function validGroup(edits, length) {
  if (!edits.length) return false;
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 0; i < sorted.length; i++) {
    const e = sorted[i];
    if (!Number.isInteger(e.start) || !Number.isInteger(e.end) || e.start < 0 || e.end < e.start || e.end > length) return false;
    if (typeof e.text !== 'string') return false;
    const next = sorted[i + 1];
    if (next && (next.start < e.end || (next.start === e.start && next.end === e.end))) return false;
    if (next && next.start === e.end && e.start === e.end && next.start === next.end) return false;
  }
  return true;
}

/** Two groups conflict when their ranges overlap or they insert at the same point. */
export function groupsConflict(a, b) {
  if (a.start === b.start) return true;
  return a.start < b.end && b.start < a.end;
}
