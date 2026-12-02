// docs/runtime-messages.md as tables, made from the record of what the engines said
// (tests/fixtures/runtime-said.json) and the decoder's catalog. `tools/runtime-messages.mjs --table`
// prints them and tests/decode.test.mjs holds the document to them.

import { CATALOG } from '../../skills/unslop-godot/scripts/lib/decode/catalog.mjs';
import { decodeText } from '../../skills/unslop-godot/scripts/lib/decode/index.mjs';
import { Facts } from '../../skills/unslop-godot/scripts/lib/facts.mjs';
import { CASES, EXIT_CASE } from '../../tests/fixtures/runtime-messages.mjs';

/** The engine whose wording a row quotes: the newest stable first, then the others. */
export const REFERENCE_ORDER = ['4.7', '4.8', '4.6', '4.4', '4.2'];

const cell = (text) => String(text).replace(/\|/g, '\\|');
const code = (text) => `\`${cell(text)}\``;

const FACTS = new Map();
const factsFor = (minor) => FACTS.get(minor) ?? FACTS.set(minor, Facts.load({ target: minor })).get(minor);

/** The kind each message of a list decodes to, in order (null for one nothing explains). */
export function kindsOfLines(lines, minor) {
  const facts = factsFor(minor);
  return lines.map((line) => decodeText(line, { facts }).messages[0]?.kind ?? null);
}

/** Every case of the record, in the fixture's order, with the exit lines last. */
function cases(record) {
  return [...CASES, EXIT_CASE].filter((c) => record.said[c.id]);
}

/** One row for each kind: the case and the message that show it, from the first engine that prints it. */
export function kindRows(record) {
  const rows = [];
  for (const kind of CATALOG) {
    let found = null;
    for (const minor of REFERENCE_ORDER) {
      for (const c of cases(record)) {
        const lines = record.said[c.id]?.[minor] ?? [];
        const at = kindsOfLines(lines, minor).indexOf(kind.id);
        if (at >= 0) {
          found = { kind: kind.id, case: c.id, engine: record.engines[minor], line: lines[at] };
          break;
        }
      }
      if (found) break;
    }
    if (found) rows.push(found);
    else if (kind.example) rows.push({ kind: kind.id, case: null, engine: null, line: kind.example });
  }
  return rows;
}

/** The kind table: the wording the engines print, one row for each kind the catalog knows. */
export function kindTable(record) {
  const out = ['| Kind | Case | Engine | The message |', '| --- | --- | --- | --- |'];
  for (const r of kindRows(record)) {
    out.push(`| \`${r.kind}\` | ${r.case ? `\`${r.case}\`` : 'none (source)'} | ${r.engine ?? 'source'} | ${code(r.line.replace(/^(?:SCRIPT )?(?:ERROR|WARNING): /, ''))} |`);
  }
  return out.join('\n');
}

/** The cases whose messages are not the same on every engine, with the engines that agree grouped. */
export function differenceRows(record) {
  const rows = [];
  for (const c of cases(record)) {
    const groups = new Map();
    for (const [minor, lines] of Object.entries(record.said[c.id])) {
      const key = lines.join('\n');
      (groups.get(key) ?? groups.set(key, { lines, engines: [] }).get(key)).engines.push(minor);
    }
    if (groups.size < 2) continue;
    for (const { lines, engines } of groups.values()) rows.push({ case: c.id, engines: engines.sort(), lines });
  }
  return rows;
}

/** The difference table: where an engine words a message differently, or says another number of them. */
export function differenceTable(record) {
  const out = ['| Case | Engines | What they print |', '| --- | --- | --- |'];
  for (const r of differenceRows(record)) {
    const said = r.lines.length ? r.lines.map((l) => code(l.replace(/^(?:SCRIPT )?(?:ERROR|WARNING): /, ''))).join('<br>') : 'nothing';
    out.push(`| \`${r.case}\` | ${r.engines.join(', ')} | ${said} |`);
  }
  return out.join('\n');
}
