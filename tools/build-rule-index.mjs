#!/usr/bin/env node
// Reads the two design documents (the spec and the knowledge base) and writes one list of every rule
// they name: ID, short title, severity, fix tier and how it would be detected. The scanner, `rules`,
// `explain` and the catalog use that list to say which rules are shipped and which are not, and what
// kind of check each of the others needs.
//
// Usage: node tools/build-rule-index.mjs <spec.md> <knowledge-base.md> [--out file] [--check]
// The documents are not part of this repository: the output is committed, and this runs only when
// the documents change. `--check` writes nothing and exits 1 when the output would differ.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const INDEX_PATH = join(HERE, '..', 'skills', 'unslop-godot', 'facts', 'rule-index.json');

const ID = /^[A-Z]\d{3}$/;
const SEVERITY = { E: 'error', W: 'warning', A: 'advisory' };

/** Cells of a markdown table row; a pipe inside backticks is part of the cell. */
function cells(line) {
  const out = [];
  let cell = '';
  let code = false;
  for (const ch of line.trim()) {
    if (ch === '`') code = !code;
    if (ch === '|' && !code) {
      out.push(cell.trim());
      cell = '';
    } else {
      cell += ch;
    }
  }
  out.push(cell.trim());
  if (out[0] === '') out.shift();
  if (out.at(-1) === '') out.pop();
  return out;
}

/** The title as one plain line: no emphasis marks, and the first clause when the document writes a paragraph. */
function plain(text) {
  let t = text.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  for (const cut of t.matchAll(/(?<=\S)(?:: |; | \(|\. )/g)) {
    if (cut.index >= 12) {
      t = t.slice(0, cut.index);
      break;
    }
  }
  return t.length > 90 ? `${t.slice(0, 87).replace(/\s+\S*$/, '')}...` : t;
}

/** Detect words in the documents' own spelling, as the kinds this tool uses. Empty for "—". */
function detectKinds(text) {
  const t = text.toLowerCase();
  const kinds = [];
  const add = (k) => { if (!kinds.includes(k)) kinds.push(k); };
  // "pattern + monitor" and "pattern + measurement guidance" are a pattern with advice on how to measure: not a second kind of check.
  for (const m of t.matchAll(/pattern|tokenizer|facts|signatures|rename|scene|project|engine|probe|judgment/g)) {
    add({ rename: 'facts', signatures: 'facts', tokenizer: 'pattern' }[m[0]] ?? m[0]);
  }
  return kinds;
}

/** Every severity a cell names (`E/W/A`), leaving out what sits in brackets: "A (W when pathological)" is advisory. */
function severitiesOf(text) {
  const words = text.replace(/\([^)]*\)/g, '').replace(/[*`]/g, '');
  return [...new Set([...words.matchAll(/\b([EWA])\b/g)].map((m) => SEVERITY[m[1]]))];
}

function tiersOf(text) {
  return [...new Set([...text.replace(/\([^)]*\)/g, '').toLowerCase().matchAll(/\b(auto|review|manual|none)\b/g)].map((m) => m[1]))];
}

/** What a rule's own cell says: with "E/W" the first is the one that counts, and the second is when it is a milder case. */
const severityOf = (text) => severitiesOf(text)[0] ?? null;
const tierOf = (text) => tiersOf(text)[0] ?? null;
/** What a row for a whole range says: a value only when the row names exactly one, since "E/W/A" fits every rule in it. */
const rangeValue = (values) => (values.length === 1 ? values[0] : null);

/**
 * What reading an item changes. The documents give some items a detect kind for their whole family, and
 * some items are the same mistake as a rule under another ID. `detect` replaces the kinds, `sameAs`
 * says which other rule reports it.
 */
const OVERRIDES = {
  // Advice with nothing to match on in the code.
  K003: { detect: ['judgment'] }, K004: { detect: ['judgment'] }, K005: { detect: ['judgment'] }, K006: { detect: ['judgment'] },
  K011: { detect: ['judgment'] }, K012: { detect: ['judgment'] }, K014: { detect: ['judgment'] }, T021: { detect: ['judgment'] },
  Y009: { detect: ['judgment'] }, Y010: { detect: ['judgment'] }, Y011: { detect: ['judgment'] }, Y013: { detect: ['judgment'] },
  Y014: { detect: ['scene'] },
  // "range() worries": the item says not to flag it.
  O011: { detect: [] },
  // The same mistake, written up twice.
  K002: { sameAs: 'S001' }, Y008: { sameAs: 'D004' }, O005: { sameAs: 'S004' }, O031: { sameAs: 'L001' }, B013: { sameAs: 'T027' }, H001: { sameAs: 'V007' },
};

/** Where the spec gives a note to verify instead of a severity: T011 is a standalone string, which the engine reports as a warning. */
const SPEC_SEVERITY = { T011: 'warning' };

/** What a spec table says when it has no Detect column (the rule list of 15.7, 15.8 and 15.9). */
const SPEC_DETECT = { F001: 'scene', F002: 'scene', F003: 'project', F004: 'project', F005: 'project', P001: 'project', P002: 'scene project', P003: 'project', P004: 'project' };

export function parseSpec(text) {
  const start = text.indexOf('## 15. The slop catalog');
  const end = text.indexOf('## 16. Semantic review');
  const out = [];
  let header = null;
  for (const line of text.slice(start, end).split('\n')) {
    if (!line.startsWith('|')) continue;
    const row = cells(line);
    if (/^id$/i.test(row[0])) {
      header = row.map((h) => h.toLowerCase());
      continue;
    }
    if (!ID.test(row[0] ?? '') || !header) continue;
    const at = (name) => {
      const i = header.findIndex((h) => h === name || h.startsWith(name));
      return i < 0 ? null : row[i] ?? null;
    };
    const judgmentTable = header.includes('smell'); // 15.6: always judgment, always advisory
    out.push({
      id: row[0],
      title: plain(at('rule') ?? at('smell') ?? ''),
      severity: judgmentTable ? 'advisory' : severityOf(at('sev') ?? '') ?? SPEC_SEVERITY[row[0]] ?? null,
      tier: judgmentTable ? 'none' : tierOf(at('tier') ?? ''),
      detect: judgmentTable ? ['judgment'] : detectKinds(at('detect') ?? SPEC_DETECT[row[0]] ?? ''),
      versions: at('versions') && at('versions') !== '—' ? at('versions') : null,
      source: 'spec',
    });
  }
  // 15.9 names the shader rules in a sentence, not a table.
  out.push({ id: 'H001', title: 'Godot 3 shader words in .gdshader files and embedded shader code (V007 for shaders)', severity: 'error', tier: 'auto', detect: ['facts'], versions: null, source: 'spec' });
  out.push({ id: 'H002', title: 'A shader that does not compile draws with the default material, silently', severity: 'error', tier: 'manual', detect: ['engine'], versions: null, source: 'spec' });
  return out;
}

export function parseKnowledgeBase(text) {
  const lines = text.split('\n');
  const out = [];
  const defaults = []; // Part 23 rows: { from, to, severity, tier, detect }
  let inIndex = false;
  let header = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('## ')) {
      inIndex = line.startsWith('## Part 23');
      header = null;
    }
    const item = /^###\s+([A-Z]\d{3})\s+·\s+(.+)$/.exec(line);
    if (item) {
      const meta = lines.slice(i + 1, i + 4).find((l) => l.startsWith('**') && l.includes(' · '));
      const parts = meta ? meta.replace(/\*\*/g, '').split(' · ').map((p) => p.trim()) : [];
      out.push({
        id: item[1],
        title: plain(item[2].replace(/`/g, '')),
        severity: parts[0] ? severityOf(parts[0]) : null,
        tier: parts[1] ? tierOf(parts[1]) : null,
        versions: parts[2] ?? null,
        detect: parts[3] ? detectKinds(parts[3]) : [],
        source: 'knowledge-base',
      });
      continue;
    }
    if (!line.startsWith('|')) continue;
    const row = cells(line);
    if (/^id$/i.test(row[0])) {
      header = row.map((h) => h.toLowerCase());
      continue;
    }
    if (inIndex) {
      const range = /^([A-Z])(\d{3})(?:\s*[–-]\s*(?:[A-Z])?(\d{3}))?$/.exec(row[0] ?? '');
      if (range && row.length >= 5) {
        // A row for a range lists what its rules use ("E/W/A"): it settles a field only when it names one value.
        defaults.push({ family: range[1], from: Number(range[2]), to: Number(range[3] ?? range[2]), severity: rangeValue(severitiesOf(row[2])), tier: rangeValue(tiersOf(row[3])), detect: detectKinds(row[4]) });
      }
      continue;
    }
    if (ID.test(row[0] ?? '') && header) out.push({ id: row[0], title: plain(row[1].replace(/`/g, '')), severity: null, tier: null, versions: null, detect: [], source: 'knowledge-base' });
  }
  return { rules: out, defaults };
}

/** The two documents merged: the spec's own columns first, the knowledge base's items next, Part 23 for what is still missing. */
export function buildIndex(specText, kbText) {
  const spec = parseSpec(specText);
  const { rules: kb, defaults } = parseKnowledgeBase(kbText);
  const byId = new Map();
  for (const entry of [...spec, ...kb]) {
    const have = byId.get(entry.id);
    if (!have) {
      byId.set(entry.id, { ...entry, source: [entry.source] });
      continue;
    }
    have.source.push(entry.source);
    for (const key of ['severity', 'tier', 'versions']) have[key] ??= entry[key];
    if (!have.detect.length) have.detect = entry.detect;
    if (!have.title) have.title = entry.title;
  }
  for (const entry of byId.values()) {
    const number = Number(entry.id.slice(1));
    const row = defaults.find((d) => d.family === entry.id[0] && number >= d.from && number <= d.to);
    if (row) {
      entry.severity ??= row.severity;
      entry.tier ??= row.tier;
      if (!entry.detect.length) entry.detect = row.detect;
    }
  }
  const rules = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id)).map((e) => {
    const change = OVERRIDES[e.id] ?? {};
    const entry = { id: e.id, title: e.title, severity: e.severity, tier: e.tier, detect: change.detect ?? e.detect };
    if (e.versions && !/^all$/i.test(e.versions)) entry.versions = e.versions;
    if (change.sameAs) entry.sameAs = change.sameAs;
    return entry;
  });
  return { schema: 1, generator: 'tools/build-rule-index.mjs', rules };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const files = args.filter((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--out');
  const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : INDEX_PATH;
  if (files.length !== 2) {
    process.stderr.write('Usage: node tools/build-rule-index.mjs <spec.md> <knowledge-base.md> [--out file] [--check]\n');
    process.exit(2);
  }
  const index = buildIndex(readFileSync(files[0], 'utf8'), readFileSync(files[1], 'utf8'));
  // One rule to a line: a change to one rule shows as a change to one line.
  const text = `{\n"schema": ${index.schema},\n"generator": ${JSON.stringify(index.generator)},\n"rules": [\n${index.rules.map((r) => JSON.stringify(r)).join(',\n')}\n]\n}\n`;
  if (args.includes('--check')) {
    const same = existsSync(out) && readFileSync(out, 'utf8') === text;
    if (!same) process.stderr.write(`out of date: ${out}\n`);
    process.exit(same ? 0 : 1);
  }
  writeFileSync(out, text);
  process.stdout.write(`wrote ${out}: ${index.rules.length} rules\n`);
}
