// How close two names are, and which of a list a mistyped name was probably meant to be.

/** The edits (insert, delete, change a letter, swap two next to each other) that turn `a` into `b`. */
export function editDistance(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m || !n) return Math.max(m, n);
  let older = new Array(n + 1);
  let prev = new Array(n + 1);
  let cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, older[j - 2] + 1);
      cur[j] = d;
    }
    [older, prev, cur] = [prev, cur, older];
  }
  return prev[n];
}

const squash = (s) => s.toLowerCase().replace(/[_\s-]/g, '');

/**
 * Names in `candidates` that `name` was probably meant to be, best first. A name matches when it
 * is the same word in another case or with other underscores (`_on_Button_pressed` and
 * `_on_button_pressed`), when one starts with the other (`Sprite` and `Sprite2D`), or when a few
 * letters differ. At most `limit` come back. `edits` caps the letters that may differ: a long name
 * has room for a whole other word (`_on_start_button_pressed`, `_on_quit_button_pressed`).
 */
export function nearest(name, candidates, { limit = 3, edits = Infinity } = {}) {
  const want = squash(name);
  const scored = [];
  for (const c of candidates) {
    if (c === name) continue;
    const have = squash(c);
    let score;
    if (have === want) score = 0;
    else if (Math.min(want.length, have.length) >= 3 && (have.startsWith(want) || want.startsWith(have)) && Math.abs(have.length - want.length) <= 4) score = 1 + Math.abs(have.length - want.length) / 10;
    else {
      const allowed = Math.min(edits, Math.max(1, Math.floor(want.length / 4)));
      if (Math.abs(have.length - want.length) > allowed) continue; // an edit changes the length by one: skip the far ones without counting
      const d = editDistance(want, have);
      if (d <= allowed) score = 2 + d;
      else continue;
    }
    scored.push([score, c]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1].length - b[1].length || a[1].localeCompare(b[1]));
  return scored.slice(0, limit).map((x) => x[1]);
}

/**
 * The one name in `candidates` that `name` is certainly a slip of: the same word in another case
 * or with other underscores, or the same word with a suffix (`Sprite` and `Sprite2D`). Null when
 * nothing fits or two fit equally well, because a wrong guess in an edit is worse than none.
 */
export function strongMatch(name, candidates) {
  const want = squash(name);
  const hits = candidates.filter((c) => {
    if (c === name) return false;
    const have = squash(c);
    return have === want || (want.length >= 3 && have.startsWith(want) && have.length - want.length <= 4) || (have.length >= 3 && want.startsWith(have) && want.length - have.length <= 4);
  });
  const exact = hits.filter((c) => squash(c) === want);
  if (exact.length === 1) return exact[0];
  return hits.length === 1 ? hits[0] : null;
}

/**
 * The handler a script already has for a connection whose method it lacks: a name that starts like
 * an editor handler (`_on_`), ends with the same signal and says the same thing about the node in
 * between, with a word more or a word less (`_on_retry_pressed` and `_on_retry_button_pressed`).
 * Null when nothing fits or two fit, because a wrong guess in an edit is worse than none.
 */
export function handlerFor(method, signal, candidates) {
  const words = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split('_').filter(Boolean);
  const tail = String(signal).toLowerCase().split('_').filter(Boolean);
  /** The words between `on` and the signal, or null when the name is not shaped like a handler of this signal. */
  const middle = (name) => {
    const all = words(name);
    if (all[0] !== 'on' || all.length < tail.length + 2 || tail.some((word, i) => all[all.length - tail.length + i] !== word)) return null;
    return all.slice(1, all.length - tail.length);
  };
  const inOrder = (small, big) => {
    let at = 0;
    for (const word of big) if (word === small[at]) at++;
    return at === small.length;
  };
  const want = middle(method);
  if (!want) return null;
  const hits = candidates.filter((c) => {
    if (c === method) return false;
    const have = middle(c);
    return have && (have.length <= want.length ? inOrder(have, want) : inOrder(want, have));
  });
  return hits.length === 1 ? hits[0] : null;
}
