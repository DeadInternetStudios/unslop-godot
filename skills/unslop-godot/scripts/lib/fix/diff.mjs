// A unified diff built from the edits themselves. A fix touches a few lines, so the
// diff only has to compare the lines around each edit, not the whole file. That keeps it
// fast on a 10,000 line script and exact about what the fix changes.

import { applyEdits } from './edits.mjs';

function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
}

function lineAt(starts, offset) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
  }
  return lo;
}

function splitLines(text) {
  if (text === '') return [];
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** Compare two short lists of lines. Returns [{ t: ' ' | '-' | '+', text }]. */
function compareLines(a, b) {
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  let endA = a.length;
  let endB = b.length;
  while (endA > prefix && endB > prefix && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const ops = [];
  for (let i = 0; i < prefix; i++) ops.push({ t: ' ', text: a[i] });
  const midA = a.slice(prefix, endA);
  const midB = b.slice(prefix, endB);
  if (midA.length * midB.length > 160000) {
    for (const text of midA) ops.push({ t: '-', text });
    for (const text of midB) ops.push({ t: '+', text });
  } else {
    const rows = midA.length + 1;
    const cols = midB.length + 1;
    const lcs = Array.from({ length: rows }, () => new Uint32Array(cols));
    for (let i = midA.length - 1; i >= 0; i--) {
      for (let j = midB.length - 1; j >= 0; j--) {
        lcs[i][j] = midA[i] === midB[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < midA.length || j < midB.length) {
      if (i < midA.length && j < midB.length && midA[i] === midB[j]) { ops.push({ t: ' ', text: midA[i] }); i++; j++; }
      else if (i < midA.length && (j === midB.length || lcs[i + 1][j] >= lcs[i][j + 1])) { ops.push({ t: '-', text: midA[i] }); i++; }
      else { ops.push({ t: '+', text: midB[j] }); j++; }
    }
  }
  for (let i = endA; i < a.length; i++) ops.push({ t: ' ', text: a[i] });
  return ops;
}

/**
 * Hunks for a set of edits over `src`.
 * @returns {{ oldStart:number, oldCount:number, newStart:number, newCount:number, lines:{t:string,text:string}[] }[]}
 */
export function diffFromEdits(src, edits, { context = 2 } = {}) {
  if (!edits.length) return [];
  const starts = lineStarts(src);
  const lastLine = splitLines(src).length - 1;
  const lineEnd = (i) => (i + 1 < starts.length ? starts[i + 1] : src.length);
  const sorted = [...edits].sort((a, b) => a.start - b.start);

  const groups = [];
  for (const e of sorted) {
    const first = lineAt(starts, e.start);
    const last = Math.max(first, lineAt(starts, Math.max(e.start, e.end - 1)));
    const open = groups[groups.length - 1];
    if (open && first <= open.last + 2 * context + 1) {
      open.last = Math.max(open.last, last);
      open.edits.push(e);
    } else {
      groups.push({ first, last, edits: [e] });
    }
  }

  const original = splitLines(src);
  const hunks = [];
  let shift = 0;
  for (const g of groups) {
    const from = starts[g.first];
    const to = lineEnd(g.last);
    const region = src.slice(from, to);
    const patched = applyEdits(region, g.edits.map((e) => ({ start: e.start - from, end: e.end - from, text: e.text })));
    const before = Math.max(0, g.first - context);
    const lastRegionLine = Math.min(lastLine, g.last);
    const after = Math.min(lastLine, lastRegionLine + context);
    const ops = [];
    for (let i = before; i < g.first; i++) ops.push({ t: ' ', text: original[i] });
    ops.push(...compareLines(splitLines(region), splitLines(patched)));
    for (let i = lastRegionLine + 1; i <= after; i++) ops.push({ t: ' ', text: original[i] });

    const firstChange = ops.findIndex((o) => o.t !== ' ');
    let lastChange = -1;
    for (let i = ops.length - 1; i >= 0; i--) if (ops[i].t !== ' ') { lastChange = i; break; }
    if (firstChange === -1) continue;
    const keepFrom = Math.max(0, firstChange - context);
    const keepTo = Math.min(ops.length, lastChange + context + 1);
    let oldBefore = 0;
    let newBefore = 0;
    for (let i = 0; i < keepFrom; i++) {
      if (ops[i].t !== '+') oldBefore++;
      if (ops[i].t !== '-') newBefore++;
    }
    const kept = ops.slice(keepFrom, keepTo);
    const oldCount = kept.filter((o) => o.t !== '+').length;
    const newCount = kept.filter((o) => o.t !== '-').length;
    const oldStart = before + 1 + oldBefore;
    hunks.push({ oldStart, oldCount, newStart: oldStart + shift + (newBefore - oldBefore), newCount, lines: kept });
    shift += newCount - oldCount;
  }
  return hunks;
}

/** `git apply` accepts this. Colour is optional. */
export function formatUnified(rel, hunks, { colorize = false } = {}) {
  const paint = (code, s) => (colorize ? `\u001b[${code}m${s}\u001b[0m` : s);
  const out = [paint(2, `--- a/${rel}`), paint(2, `+++ b/${rel}`)];
  for (const h of hunks) {
    out.push(paint(36, `@@ -${h.oldStart},${h.oldCount} +${h.newStart},${h.newCount} @@`));
    for (const l of h.lines) {
      if (l.t === '-') out.push(paint(31, `-${l.text}`));
      else if (l.t === '+') out.push(paint(32, `+${l.text}`));
      else out.push(` ${l.text}`);
    }
  }
  return out.join('\n');
}
