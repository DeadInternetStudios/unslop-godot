// A unified diff of two texts, line by line. Fixes change a few lines of a long file, so the
// diff uses Myers' O(ND) algorithm after trimming what both texts share, and gives up on a
// block that differs everywhere (it reports that block as removed and added whole).

const MAX_EDIT_DISTANCE = 1500;

function splitLines(text) {
  if (text === '') return [];
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** Edit script between two arrays of strings: ' ' same, '-' only in a, '+' only in b. */
function myers(a, b) {
  const n = a.length;
  const m = b.length;
  const limit = Math.min(n + m, MAX_EDIT_DISTANCE);
  const offset = limit + 1;
  const v = new Int32Array(2 * limit + 3);
  const trace = [];
  for (let d = 0; d <= limit; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x;
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) x = v[offset + k + 1];
      else x = v[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[offset + k] = x;
      if (x >= n && y >= m) return backtrack(trace, n, m, d, offset);
    }
  }
  return null;
}

function backtrack(trace, n, m, last, offset) {
  const ops = [];
  let x = n;
  let y = m;
  for (let d = last; d > 0; d--) {
    const v = trace[d];
    const k = x - y;
    const prevK = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]) ? k + 1 : k - 1;
    const prevX = v[offset + prevK];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) { ops.push(' '); x--; y--; }
    if (x === prevX) { ops.push('+'); y--; } else { ops.push('-'); x--; }
  }
  while (x > 0 && y > 0) { ops.push(' '); x--; y--; }
  return ops.reverse();
}

/** Within each run of changes, removals come before additions, as readers expect. */
function orderRuns(ops) {
  const out = [];
  let minus = [];
  let plus = [];
  const flush = () => { out.push(...minus, ...plus); minus = []; plus = []; };
  for (const op of ops) {
    if (op === ' ') { flush(); out.push(op); } else if (op === '-') minus.push(op); else plus.push(op);
  }
  flush();
  return out;
}

/** [{ t, text }] for two texts. */
export function diffLines(beforeText, afterText) {
  const a = splitLines(beforeText);
  const b = splitLines(afterText);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const midA = a.slice(head, a.length - tail);
  const midB = b.slice(head, b.length - tail);
  const script = midA.length || midB.length ? myers(midA, midB) : [];
  const ops = [];
  for (let i = 0; i < head; i++) ops.push({ t: ' ', text: a[i] });
  if (script) {
    let ia = 0;
    let ib = 0;
    for (const op of orderRuns(script)) {
      if (op === ' ') { ops.push({ t: ' ', text: midA[ia] }); ia++; ib++; }
      else if (op === '-') { ops.push({ t: '-', text: midA[ia] }); ia++; }
      else { ops.push({ t: '+', text: midB[ib] }); ib++; }
    }
  } else {
    for (const text of midA) ops.push({ t: '-', text });
    for (const text of midB) ops.push({ t: '+', text });
  }
  for (let i = a.length - tail; i < a.length; i++) ops.push({ t: ' ', text: a[i] });
  return ops;
}

/**
 * Hunks with `context` lines around each change.
 * @returns {{ oldStart:number, oldCount:number, newStart:number, newCount:number, lines:{t:string,text:string}[] }[]}
 */
export function unifiedHunks(beforeText, afterText, { context = 2 } = {}) {
  const ops = diffLines(beforeText, afterText);
  const changed = [];
  ops.forEach((op, i) => { if (op.t !== ' ') changed.push(i); });
  if (!changed.length) return [];

  const ranges = [];
  for (const i of changed) {
    const from = Math.max(0, i - context);
    const to = Math.min(ops.length, i + context + 1);
    const open = ranges[ranges.length - 1];
    if (open && from <= open.to) open.to = Math.max(open.to, to);
    else ranges.push({ from, to });
  }

  const lineNumbers = [];
  let oldLine = 1;
  let newLine = 1;
  for (const op of ops) {
    lineNumbers.push([oldLine, newLine]);
    if (op.t !== '+') oldLine++;
    if (op.t !== '-') newLine++;
  }
  return ranges.map(({ from, to }) => {
    const lines = ops.slice(from, to);
    return {
      oldStart: lineNumbers[from][0],
      oldCount: lines.filter((l) => l.t !== '+').length,
      newStart: lineNumbers[from][1],
      newCount: lines.filter((l) => l.t !== '-').length,
      lines,
    };
  });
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
