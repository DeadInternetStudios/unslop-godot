#!/usr/bin/env node
// Builds two pages in skills/unslop-godot/references/ about what a Godot 3 name, keyword or call
// became in Godot 4. godot3-to-4.md is short enough to read whole: syntax, calls, the names with no
// replacement. godot3-renames.md is the long table of one-to-one renames, to search. Every row
// comes from something the scanner also uses: the engine's own
// rename table (facts/renames_3to4.json), the rows of rules/godot3-advice.mjs and rules/renames-extra.mjs,
// and the syntax rows in tools/data/godot3-syntax.mjs. A row is written only when the Godot 4
// name it offers exists in the newest facts, and a "gone" row only when the Godot 3.6 class reference had the name.
//
// Usage: node tools/build-godot3-sheet.mjs [--check]
// `--check` writes nothing and exits 1 when the file is out of date (the test suite does this).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Facts } from '../skills/unslop-godot/scripts/lib/facts.mjs';
import { ADVICE_ROWS } from '../skills/unslop-godot/scripts/lib/rules/godot3-advice.mjs';
import { loadRenames, replacementExists } from '../skills/unslop-godot/scripts/lib/rules/renames-data.mjs';
import { EXTRA } from '../skills/unslop-godot/scripts/lib/rules/renames-extra.mjs';
import { knownName } from './build-versions.mjs';
import { unknownGodot4Names } from './lib/godot4-names.mjs';
import { CALLS, SYNTAX } from './data/godot3-syntax.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REFERENCES = join(HERE, '..', 'skills', 'unslop-godot', 'references');
export const SHEET_PATH = join(REFERENCES, 'godot3-to-4.md');
export const RENAMES_PATH = join(REFERENCES, 'godot3-renames.md');

const code = (s) => `\`${s}\``;

function table(head, rows) {
  const cell = (c) => {
    if (/[|\n]/.test(c)) throw new Error(`a table cell may not hold a pipe or a newline: ${c}`);
    return c;
  };
  return [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)];
}

/** Every name inside backticks must exist in the version the page is written for. */
function checkNames(facts, text, where) {
  const problems = unknownGodot4Names(facts, text, where);
  if (problems.length) throw new Error(`${problems.join('\n')}\n(in Godot ${facts.target.label})`);
}

function syntaxSection(facts) {
  const out = ['## Syntax', '', 'Godot 4 does not parse the Godot 3 forms at all, so the script fails to load.', ''];
  const rows = SYNTAX.map((r) => {
    checkNames(facts, r.new, r.old);
    return [code(r.old), r.new];
  });
  out.push(...table(['Godot 3', 'Godot 4'], rows), '');
  return out;
}

function callsSection(facts) {
  const out = ['## Calls that changed shape', '', 'The name still exists, or looks as if it should, but the arguments or the object changed.', ''];
  const rows = CALLS.map((r) => {
    checkNames(facts, r.new, r.old);
    return [code(r.old), r.new];
  });
  out.push(...table(['Godot 3', 'Godot 4'], rows), '');
  return out;
}

/** `File`, `OS.window_size`, `Tween.start()`: the way a Godot 3 name is written, with `()` on a method. */
function shown(facts, key) {
  const g3 = facts.godot3;
  if (key.startsWith('@GDScript.')) {
    if (!g3.member('@GDScript', key.slice(10))) throw new Error(`${key} is not in the Godot 3.6 class reference`);
    return `${key.slice(10)}()`;
  }
  const dot = key.indexOf('.');
  if (dot === -1) {
    if (!g3.hasClass(key)) throw new Error(`${key} is not a class in the Godot 3.6 class reference`);
    return key;
  }
  const hit = g3.member(key.slice(0, dot), key.slice(dot + 1));
  if (!hit) throw new Error(`${key} is not in the Godot 3.6 class reference`);
  return hit.kind === 'method' ? `${key}()` : key;
}

function goneSection(facts) {
  const groups = new Map(); // text -> keys, in file order
  for (const { key, text } of ADVICE_ROWS) {
    if (!groups.has(text)) groups.set(text, []);
    groups.get(text).push(key);
  }
  const sections = { classes: [], singletons: [], members: [] };
  for (const [text, keys] of groups) {
    checkNames(facts, text, keys[0]);
    const shownKeys = keys.map((k) => shown(facts, k));
    const row = [shownKeys.map(code).join(', '), text];
    const first = keys[0];
    if (!first.includes('.')) sections.classes.push(row);
    else if (/^(OS|Engine|JSON|@GDScript)\./.test(first)) sections.singletons.push(row);
    else sections.members.push(row);
  }
  for (const f of EXTRA.gone) {
    if (!facts.godot3.member('@GDScript', f.from)) throw new Error(`${f.from} is not a function in the Godot 3.6 class reference`);
    checkNames(facts, f.advice, f.from);
    sections.singletons.push([code(`${f.from}()`), f.advice]);
  }
  const byFirst = (a, b) => a[0].localeCompare(b[0]);
  const out = [
    '## Gone: write something else',
    '',
    'Godot 3.6 had these. Godot 4 has no name to swap in, so the fix is a different call. `unslop` reports them as V013.',
    '',
    '### Classes', '',
    ...table(['Godot 3', 'Godot 4'], sections.classes.sort(byFirst)), '',
    '### Singletons and functions', '',
    ...table(['Godot 3', 'Godot 4'], sections.singletons.sort(byFirst)), '',
    '### Members of other classes', '',
    ...table(['Godot 3', 'Godot 4'], sections.members.sort(byFirst)), '',
  ];
  return out;
}

function movedSection(facts) {
  const rows = EXTRA.moved.map((m) => {
    if (!facts.godot3.member(m.cls, m.from)) throw new Error(`${m.cls}.${m.from} is not in the Godot 3.6 class reference`);
    const to = `${m.toCls}.${m.to}`;
    if (!knownName(facts, to)) throw new Error(`${to} does not exist in Godot ${facts.target.label}`);
    return [code(`${m.cls}.${m.from}()`), code(`${to}()`)];
  });
  return ['## Moved to another class', '', ...table(['Godot 3', 'Godot 4'], rows), ''];
}

/** The engine's `high` rows for one kind whose Godot 4 side exists and whose Godot 3 side is really gone. */
function renameRows(facts, raw, kind) {
  const rows = [];
  let left = 0;
  for (const row of raw.tables[kind]) {
    if (row.conf !== 'high' || row.from === row.to) continue;
    const stillThere = kind === 'class' || kind === 'builtin_type' ? facts.hasClass(row.from) : kind === 'color' ? false : facts.memberExists(row.from) || !!facts.resolveGlobal(row.from);
    if (stillThere || !replacementExists(kind, row.to, { facts })) { left++; continue; }
    rows.push(row);
  }
  rows.sort((a, b) => a.from.localeCompare(b.from) || String(a.note).localeCompare(String(b.note)));
  return { rows, left };
}

function renamedSections(facts) {
  const { raw } = loadRenames();
  const out = [
    '# Godot 3 names that Godot 4 renamed',
    '',
    `The engine's own conversion table, kept where its row is certain and the Godot 4 name exists in the Godot ${facts.target.label} class reference. \`unslop fix\` applies the safe ones. This page is long: search it for the Godot 3 name (for example \`add_color_override\`) and do not read it whole. Syntax, changed calls and the names with no replacement are on [godot3-to-4.md](godot3-to-4.md).`,
    '',
  ];
  let left = 0;
  const two = (title, kinds) => {
    const all = kinds.flatMap((k) => { const r = renameRows(facts, raw, k); left += r.left; return r.rows; });
    all.sort((a, b) => a.from.localeCompare(b.from));
    out.push(`## ${title}`, '', ...table(['Godot 3', 'Godot 4'], all.map((r) => [code(r.from), code(r.to)])), '');
  };
  const three = (title, kind, { call = false } = {}) => {
    const r = renameRows(facts, raw, kind);
    left += r.left;
    out.push(`## ${title}`, '', ...table(['Godot 3', 'Godot 4', 'On'], r.rows.map((x) => [code(call ? `${x.from}()` : x.from), code(call ? `${x.to}()` : x.to), String(x.note ?? '').split(/,\s*/).filter(Boolean).map(code).join(', ')])), '');
  };
  two('Classes and types', ['class', 'builtin_type']);
  three('Methods', 'function', { call: true });
  three('Properties', 'property');
  three('Signals', 'signal');
  two('Constants and enums', ['enum']);
  const colors = renameRows(facts, raw, 'color');
  left += colors.left;
  const sample = colors.rows.filter((r) => r.to.includes('_')).slice(0, 3).map((r) => `${code(`Color.${r.from}`)} is ${code(`Color.${r.to}`)}`);
  out.push('## Colors', '', `Godot 3 color names were lower case words. Godot 4 writes them in upper case with underscores: ${sample.join(', ')}. ${colors.rows.length} names follow that rule. \`unslop lookup Color.<name>\` gives the Godot 4 one.`, '');
  out.push(`The engine's table has ${left} more rows that are left out. For each, either the Godot 4 name does not exist in Godot ${facts.target.label}, or the Godot 3 name still means something in Godot 4.`, '');
  return out;
}

const tidy = (lines) => `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;

/** @returns {{ [path: string]: string }} the text of every generated page, by path */
export function buildSheets(facts = Facts.load()) {
  if (!facts.godot3) throw new Error('facts/godot3.json.gz is missing; run: node tools/build-godot3.mjs');
  const from3 = facts.godot3.tag.replace(/-stable$/, '');
  const main = [
    '# Godot 3 to Godot 4',
    '',
    `What a Godot 3 keyword, call or name became in Godot 4. Generated by \`tools/build-godot3-sheet.mjs\` from the Godot ${from3} class reference and the Godot ${facts.target.label} one. Do not edit it by hand.`,
    '',
    'With a shell, `unslop scan` finds all of this and `unslop fix` applies the safe parts. Read this page when there is no shell, or to decide what to do about a row under "Gone". A Godot 4 name on the right can be newer than the project: `unslop lookup <name>` says since which version it exists.',
    '',
    'The one-to-one renames (`add_color_override` to `add_theme_color_override`, `ALIGN_CENTER` to `ALIGNMENT_CENTER`) are on [godot3-renames.md](godot3-renames.md).',
    '',
    ...syntaxSection(facts),
    ...goneSection(facts),
    ...callsSection(facts),
    ...movedSection(facts),
  ];
  return { [SHEET_PATH]: tidy(main), [RENAMES_PATH]: tidy(renamedSections(facts)) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const pages = buildSheets();
  if (process.argv.includes('--check')) {
    const stale = Object.entries(pages).filter(([path, text]) => !existsSync(path) || readFileSync(path, 'utf8') !== text);
    for (const [path] of stale) process.stderr.write(`out of date: ${path}\n`);
    if (stale.length) process.stderr.write('run: node tools/build-godot3-sheet.mjs\n');
    process.exitCode = stale.length ? 1 : 0;
  } else {
    mkdirSync(REFERENCES, { recursive: true });
    for (const [path, text] of Object.entries(pages)) {
      writeFileSync(path, text);
      process.stdout.write(`wrote ${path}\n`);
    }
  }
}
