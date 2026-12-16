// What a reader is told to read when the user only says what they see, measured against the
// symptoms this repository already keeps in evals/triggers.json.
//
// Section 2 of SKILL.md is the whole router: a list of symptoms, each followed by the note in
// references/domains/ that explains it. This tool asks two questions of that list.
//
// 1. Of the prompts that need this skill, how many are a symptom it has a sentence for?
// 2. When it has a sentence, does the sentence send the reader to the note that has the cause?
//
// The answers come from evals/symptom-notes.json, where every prompt is labelled with the note a
// reader needs. Those labels are judgements made by reading each prompt, so the second question is
// scored against one reader's opinion, not against truth. What it does measure exactly is the shape
// of the sentence list: which symptoms it names, and which it leaves out.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const TRIGGERS = join(ROOT, 'evals', 'triggers.json');
export const LABELS = join(ROOT, 'evals', 'symptom-notes.json');

/**
 * Section 2 of SKILL.md, as data: each phrase a reader is told to look for, and the notes it sends
 * them to. `writes` is the sentence from SKILL.md, so a drift between this table and the prose is
 * visible in one place.
 */
export const SENTENCES = [
  { phrase: /falls? (through|out of)|through the (floor|walls|ground)|floats?\b|floating|midair|slid(e|es|ing)\b/i, notes: ['physics-movement'], writes: '(falls through, floats, slides)' },
  { phrase: /(button|click|clicking|key|keys|pressing|press)[^.]{0,60}does(n't| not)? (\w+ )?nothing|does(n't| not)? do anything/i, notes: ['input', 'ui'], writes: '(a key does nothing), `ui.md` (a button does nothing)' },
  { phrase: /(plays?|played|sounds?|fires?)\s+twice|twice (every|each|per)|happens? twice|never (fires|triggers)/i, notes: ['signals'], writes: '(happens twice, or a handler never fires)' },
  { phrase: /froze(n)?|freezes|frozen|scene change|pause menu|paused|restarts? after i die|reload/i, notes: ['scene-lifecycle'], writes: '(a frozen menu, a node not found, state lost on reload)' },
  { phrase: /save file|saving seems|loads? (an )?empty|inventory is empty|does not load back|load(s|ed)? back/i, notes: ['saving-files'], writes: '(a save that loads back empty)' },
  { phrase: /in the editor but|when i export|after exporting|exported version|the export\b|in the export|export(ing)? to (windows|linux|mac)/i, notes: ['export-platforms'], writes: '(fine in the editor, broken when exported, or a build a store refused)' },
];

/**
 * A wider table: the symptom words each domain note itself opens with. This is not what SKILL.md
 * says. It exists to show how many of the uncovered symptoms one added sentence each would catch.
 */
export const CAUSES = {
  'animation': /animation|animat|t[- ]?pose|track|keyframe|autoplay|restart(s|ing)? from frame/i,
  'audio': /sound|audio|music|bus|volume|plays? twice|echo|boing/i,
  'export-platforms': /export(ed|ing)?|in the build|when i (run|open) the (game|build)|black screen|friend'?s (pc|laptop)/i,
  'gdscript-traps': /parse error|is not declared|nonexistent function|cannot infer|yield|instance\(\)|onready|too many arguments|three arguments|hint_/i,
  'graphics': /camera|jitter|shaky|shader|particle|resolution|pixel|draw/i,
  'input': /input|joypad|gamepad|controller|axis|key(?:\s|$)|button|click|mouse|keyboard/i,
  'math-coordinates': /rotat|angle|angle|lerp|wrap|random|degrees|radians/i,
  'multiplayer': /multiplayer|rpc|server|peer|lag|desync/i,
  'navigation': /path|nav|agent|follow|waypoint|spin in a circle/i,
  'performance': /slow|lag|stutter|fps|freezes? for|hitch/i,
  'physics-movement': /falls? through|through the (floor|walls)|float|midair|slide|gravity|jump|collision|wall|floor|move_and_slide|is_on_floor/i,
  'resources-data': /preload|load\(|\.tres|resource|item data|stats/i,
  'saving-files': /save|saved|load(s|ed)? back|file on disk|inventory is empty|json|configfile/i,
  'scene-lifecycle': /node not found|get_node|queue_free|freed|free|instantiate|add_child|remove_child|scene change|timer|never fires|reload/i,
  'signals': /signal|connect|emit|pressed\(\)|body_entered|never fires/i,
  'threads-async': /thread|await|coroutine|block(ed|ing)|async/i,
  'tool-editor': /inspector|@export|editor|tool script/i,
  'ui': /hud|label|bar|button|control|menu|anchor|container|focus/i,
};

export function readPrompts(file = TRIGGERS) {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const prompts = (data.prompts ?? []).filter((p) => p.expect === 'unslop-godot');
  if (prompts.length === 0) throw new Error(`${file}: no prompt expects unslop-godot`);
  return prompts.map((p) => ({ id: p.id, text: String(p.text).replace(/\s+/g, ' ').trim() }));
}

/**
 * The notes section 2 of SKILL.md actually names, read out of the prose rather than out of the
 * table above. If the two ever disagree, the drift is a failing test instead of a silent lie.
 */
export function namedInSkill(file = join(ROOT, 'skills', 'unslop-godot', 'SKILL.md')) {
  const text = readFileSync(file, 'utf8');
  const start = text.indexOf('## When the user only says what they see');
  if (start === -1) throw new Error(`${file}: no section on what the user says they see`);
  const next = text.indexOf('\n## ', start + 10);
  const section = text.slice(start, next === -1 ? text.length : next);
  const notes = [...section.matchAll(/`([a-z-]+)\.md`/g)].map((m) => m[1]);
  if (notes.length === 0) throw new Error(`${file}: that section names no note`);
  return [...new Set(notes)];
}

export function readLabels(file = LABELS) {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const labels = data.labels ?? [];
  if (labels.length === 0) throw new Error(`${file}: no labels`);
  const seen = new Set();
  for (const label of labels) {
    if (seen.has(label.id)) throw new Error(`${file}: ${label.id} is labelled twice`);
    seen.add(label.id);
  }
  return labels;
}

/** The notes section 2 of SKILL.md sends a message to. Empty when it has no sentence for it. */
export function shipped(text) {
  const notes = new Set();
  for (const sentence of SENTENCES) if (sentence.phrase.test(text)) for (const note of sentence.notes) notes.add(note);
  return [...notes];
}

/** The notes the wider table sends a message to, best first. */
export function caused(text) {
  const hits = [];
  for (const [note, phrase] of Object.entries(CAUSES)) {
    const match = phrase.exec(text);
    if (match) hits.push({ note, at: match.index, word: match[0] });
  }
  return hits.sort((a, b) => a.at - b.at || a.note.localeCompare(b.note)).map((h) => h.note);
}

/** Every message scored: what it needs, and whether that note is one section 2 names. */
export function judge(prompts = readPrompts(), labels = readLabels(), named = namedInSkill()) {
  const wanted = new Map(labels.map((l) => [l.id, l]));
  const reachable = new Set(named);
  const rows = [];
  for (const prompt of prompts) {
    const label = wanted.get(prompt.id);
    if (!label) throw new Error(`evals/symptom-notes.json has no label for ${prompt.id}`);
    const send = shipped(prompt.text);
    const wide = caused(prompt.text);
    rows.push({
      id: prompt.id,
      text: prompt.text,
      needs: label.note,
      why: label.why,
      send,
      wide,
      verdict: label.note === null ? 'needs no note' : (reachable.has(label.note) ? 'named' : 'not named'),
    });
  }
  return rows;
}

export function tally(rows, named = namedInSkill()) {
  const count = (pick) => rows.filter(pick).length;
  const needs = rows.filter((r) => r.needs !== null);
  const distinct = new Set(needs.map((r) => r.needs));
  return {
    prompts: rows.length,
    needsNote: needs.length,
    noNote: count((r) => r.needs === null),
    named: count((r) => r.verdict === 'named'),
    notNamed: count((r) => r.verdict === 'not named'),
    notesNeeded: distinct.size,
    notesNamed: named.length,
    namedAmongNeeded: [...distinct].filter((n) => named.includes(n)).length,
    gaps: count((r) => r.needs !== null && r.send.length === 0),
    wideRight: count((r) => (r.needs === null ? !r.wide.length : r.wide[0] === r.needs)),
  };
}

/** Notes a prompt needs that section 2 never names, with the prompt ids that need them. */
export function missingNotes(rows) {
  const out = new Map();
  for (const row of rows) {
    if (row.needs === null || row.verdict === 'named') continue;
    if (!out.has(row.needs)) out.set(row.needs, []);
    out.get(row.needs).push(row.id);
  }
  return out;
}

export function renderSummary(rows) {
  const t = tally(rows);
  const missing = missingNotes(rows);
  const lines = [];
  lines.push(`  ${t.prompts} prompts, ${t.needsNote} of them a symptom that needs a note`);
  lines.push(`  section 2 names ${t.notesNamed} notes; these prompts need ${t.notesNeeded}`);
  lines.push(`  ${t.named} of the ${t.needsNote} need a note it names, ${t.notNamed} need one it never names`);
  lines.push(`  missing: ${[...missing.keys()].join(' ') || '(none)'}`);
  lines.push(`  ${t.noNote} prompts need no note`);
  lines.push(`  the phrase table alone would land on the right note for ${t.wideRight} of ${t.prompts}`);
  return lines.join('\n');
}

export function renderGaps(rows) {
  const missing = missingNotes(rows);
  if (!missing.size) return '  every note these prompts need is named in section 2';
  return [...missing].map(([note, ids]) => `  ${note}: ${ids.length} (${ids.join(' ')})`).join('\n');
}

export function renderMarkdown(rows) {
  const t = tally(rows);
  const missing = missingNotes(rows);
  const out = [];
  out.push('| | count |');
  out.push('|---|---|');
  out.push(`| prompts that need a note | ${t.needsNote} |`);
  out.push(`| … and need a note section 2 names | ${t.named} |`);
  out.push(`| … and need one it never names | ${t.notNamed} |`);
  out.push(`| notes section 2 names | ${t.notesNamed} |`);
  out.push(`| notes these prompts need | ${t.notesNeeded} |`);
  out.push(`| prompts that need no note | ${t.noNote} |`);
  out.push(`| prompts whose own words already point at the note | ${t.wideRight} |`);
  if (missing.size) {
    out.push('');
    out.push('| note never named | prompts that need it |');
    out.push('|---|---|');
    for (const [note, ids] of missing) out.push(`| \`${note}.md\` | ${ids.length} (${ids.join(', ')}) |`);
  }
  return out.join('\n');
}

export function cli(argv) {
  const rows = judge();
  if (argv.includes('--md')) console.log(renderMarkdown(rows));
  else if (argv.includes('--gaps')) console.log(renderGaps(rows));
  else console.log(renderSummary(rows));
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = cli(process.argv.slice(2));
}
