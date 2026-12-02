// Scripts the parser could not read in full, as the scan and the report tell a person about them.
//
// `stats.unreadable` lists every script with the first thing the parser stopped at. That is the
// whole list for a program. A person is told less: where a finding already sits on the line the
// parser stopped at, the sheet names the cause (a Godot 3 keyword, a Python f-string), and a note
// that says "this did not read" over it would contradict the findings under it.

/** The unreadable scripts that no finding explains: the parser stopped on a line with no finding. */
export function unexplained(result) {
  const named = new Set(result.findings.map((f) => `${f.file}:${f.line}`));
  return (result.stats?.unreadable ?? []).filter((u) => !named.has(`${u.file}:${u.line}`));
}

// The parser's own words (`expected ), found "x"`) mean nothing in a first week with Godot, so only
// the messages that are plain English are shown. `--json` keeps all of them.
const PLAIN = new Map([['unterminated string', 'a string is never closed']]);

/** `torn.gd:4` or `torn.gd:4 (a string is never closed)`, for a sentence. */
export function placeOf(u) {
  const reason = PLAIN.get(u.message);
  return `${u.file}:${u.line}${reason ? ` (${reason})` : ''}`;
}

/** Up to three places, then "and 2 more". */
export function placesOf(list, shown = 3) {
  const named = list.slice(0, shown).map(placeOf).join(', ');
  return `${named}${list.length > shown ? ` and ${list.length - shown} more` : ''}`;
}
