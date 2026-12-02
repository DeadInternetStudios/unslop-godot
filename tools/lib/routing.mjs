// The routing eval. A model reads only the names and descriptions of a list of skills and picks the one a
// message needs, the way an app routes before it loads any skill. The list is the skill of this repository
// and eight distractors, in one alphabetical list with nothing marking which is real.
//
// A prompt is a message and the skill it needs, or null for none. A prompt with `near` looks like that
// skill and belongs elsewhere, so a description that grabs too much shows up as a wrong answer.

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TRIGGERS_FILE = join(ROOT, 'evals', 'triggers.json');
export const LOOKS_FILE = join(ROOT, 'evals', 'results', 'routing-looks.tsv');
export const NONE = 'none';
export const SET_NAME = /^(tune|holdout(-[a-z0-9]+)?)$/;

const fail = (message) => { throw new Error(message); };

/** The `name` and `description` of a SKILL.md, with plain and folded (`>-`, `>`) and literal (`|`) values. */
export function frontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match) return {};
  const lines = match[1].split(/\r?\n/);
  const data = {};
  for (let i = 0; i < lines.length; i++) {
    const m = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    const [, key, rest] = m;
    if (/^[>|][+-]?$/.test(rest)) {
      const folded = rest.startsWith('>');
      const body = [];
      while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || lines[i + 1] === '')) body.push(lines[++i].trim());
      data[key] = body.join(folded ? ' ' : '\n').trim();
    } else data[key] = rest.replace(/^(['"])(.*)\1$/, '$2');
  }
  return data;
}

/** Every `<dir>/<name>/SKILL.md` (a link to a folder counts), as `{ name, description }`, alphabetical. */
export function skillsIn(dir) {
  if (!existsSync(dir)) fail(`${dir} does not exist, so there are no skills to list in it.`);
  return readdirSync(dir)
    .filter((entry) => {
      try { return statSync(join(dir, entry)).isDirectory() && existsSync(join(dir, entry, 'SKILL.md')); } catch { return false; }
    })
    .map((entry) => {
      const data = frontmatter(readFileSync(join(dir, entry, 'SKILL.md'), 'utf8'));
      return { name: entry, description: String(data.description ?? '') };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const installedSkills = (root = ROOT) => skillsIn(join(root, 'skills'));

export function loadTriggers(file = TRIGGERS_FILE, { skills = installedSkills() } = {}) {
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    fail(`Could not read the routing prompts at ${file}: ${error.message}`);
  }
  const real = new Set(skills.map((s) => s.name));
  const names = new Set(real);
  for (const d of data.distractors ?? []) {
    if (!d.name || !d.description) fail(`${file}: every distractor needs a name and a description.`);
    if (names.has(d.name)) fail(`${file}: the distractor "${d.name}" has the name of ${real.has(d.name) ? 'a skill in skills/' : 'another distractor'}, so the list a model chooses from would hold it twice.`);
    names.add(d.name);
  }
  const ids = new Set();
  for (const p of data.prompts ?? []) {
    const where = `${file}, prompt ${p.id}`;
    if (!p.id || ids.has(p.id)) fail(`${where}: the id is missing or used twice.`);
    ids.add(p.id);
    if (!SET_NAME.test(String(p.set))) fail(`${where}: set is "tune", "holdout" or a later one such as "holdout-2".`);
    if (typeof p.text !== 'string' || !p.text.trim()) fail(`${where}: the message is empty.`);
    if (p.expect !== null && !names.has(p.expect)) fail(`${where}: expect "${p.expect}" is not a skill or a distractor. Use null for no skill.`);
    if (p.near !== undefined && !real.has(p.near)) fail(`${where}: near "${p.near}" is not a skill in skills/.`);
  }
  return data;
}

/** The list a model chooses from: the real skills and the distractors, alphabetical, with nothing marking which is which. */
/** `extras` are other skills to put the repository's among. A name that is already in the list keeps its first description. */
export function skillList(triggers, skills = installedSkills(), extras = []) {
  const seen = new Set();
  return [...skills, ...(triggers.distractors ?? []), ...extras]
    .map(({ name, description }) => ({ name, description }))
    .filter(({ name }) => !seen.has(name) && seen.add(name))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const descriptionHash = (list) => createHash('sha256').update(JSON.stringify(list.map((s) => [s.name, s.description]))).digest('hex').slice(0, 12);

export function selectPrompts(triggers, set) {
  if (set !== 'all' && !SET_NAME.test(set)) fail(`--set is a set of the prompts file (tune, holdout, holdout-2 ...) or all. Got "${set}".`);
  const chosen = triggers.prompts.filter((p) => set === 'all' || p.set === set);
  if (!chosen.length) fail(`The ${set} set holds no messages, so there is nothing to stage or score. An accuracy over 0 messages is no number.`);
  return chosen;
}

export const ask = (count, skills) => `# Pick the skill

skills.json lists ${skills} skills, each with a name and a description. prompts.json lists ${count} messages that people sent to a coding agent.

For each message, decide which one skill an app should load for it, judging only from the names and descriptions. If none fits, answer "none".

Write answers.json next to this file, one key per message id, the value a skill name from skills.json or "none":

{ "p-001": "skill-name", "p-002": "none" }

Do not read any other file. Do not look at the folder this one sits in.
`;

/** The same list in an order drawn from the seed, so the order of the file does not say what a message is. */
function shuffled(list, seed) {
  const out = [...list];
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Writes prompts.json (without the answers), skills.json and ask.md. Messages are shuffled and renumbered, so neither the order nor the id says which set or skill a message is from. */
export function stage(dest, { set = 'tune', file = TRIGGERS_FILE, skills = installedSkills(), extras = [], seed = 1 } = {}) {
  const triggers = loadTriggers(file, { skills });
  const prompts = shuffled(selectPrompts(triggers, set), seed);
  const list = skillList(triggers, skills, extras);
  mkdirSync(dest, { recursive: true });
  const order = prompts.map((p, i) => ({ id: `p-${String(i + 1).padStart(3, '0')}`, text: p.text }));
  writeFileSync(join(dest, 'prompts.json'), `${JSON.stringify(order, null, 2)}\n`);
  writeFileSync(join(dest, 'skills.json'), `${JSON.stringify(list, null, 2)}\n`);
  writeFileSync(join(dest, 'ask.md'), ask(order.length, list.length));
  writeFileSync(join(dest, 'ids.json'), `${JSON.stringify(Object.fromEntries(order.map((o, i) => [o.id, prompts[i].id])), null, 2)}\n`);
  return { prompts: order.length, skills: list.length, hash: descriptionHash(list), retired: retiredReason(triggers, set) };
}

const ratio = (a, b) => (b ? a / b : null);

/** Why a set of messages may no longer be read as a clean test, or null. `sets.<name>.retired` in the prompts file says it. */
export const retiredReason = (triggers, set) => triggers.sets?.[set]?.retired ?? null;

/**
 * `answers` maps a staged id (p-001 ...) to a skill name or "none". `ids` maps each staged id back to the prompt it was.
 */
export function scoreRouting(triggers, answers, { set = 'tune', skills = installedSkills(), extras = [], ids } = {}) {
  const prompts = selectPrompts(triggers, set);
  const list = skillList(triggers, skills, extras);
  const listed = new Set([...list.map((s) => s.name), NONE]);
  const staged = ids ?? Object.fromEntries(shuffled(prompts, 1).map((p, i) => [`p-${String(i + 1).padStart(3, '0')}`, p.id]));
  const byPrompt = new Map(Object.entries(staged).map(([stagedId, id]) => [id, stagedId]));
  let correct = 0;
  const wrong = [];
  const unanswered = [];
  const unlisted = [];
  const classes = new Map([...listed].map((name) => [name, { tp: 0, fp: 0, fn: 0 }]));
  for (const p of prompts) {
    const stagedId = byPrompt.get(p.id);
    const raw = answers[stagedId];
    if (raw === undefined) { unanswered.push(p.id); continue; }
    const got = raw === null ? NONE : String(raw);
    const expect = p.expect ?? NONE;
    if (!listed.has(got)) unlisted.push({ id: p.id, got });
    if (got === expect) {
      correct++;
      classes.get(expect).tp++;
    } else {
      wrong.push({ id: p.id, text: p.text, expect, got, near: p.near ?? null });
      classes.get(expect).fn++;
      if (classes.has(got)) classes.get(got).fp++;
    }
  }
  const out = {};
  for (const [name, c] of classes) if (c.tp + c.fp + c.fn) out[name] = { ...c, precision: ratio(c.tp, c.tp + c.fp), recall: ratio(c.tp, c.tp + c.fn) };
  return { set, prompts: prompts.length, correct, accuracy: ratio(correct, prompts.length), unanswered, unlisted, descriptions: descriptionHash(list), retired: retiredReason(triggers, set), classes: out, wrong };
}

/** Every score of a set that is not the tune set is written down, and the look is counted for that set: a second look at the same set is a tuned number unless the protocol planned it. */
export function recordLook(result, { file = LOOKS_FILE, label = '' } = {}) {
  if (result.set === 'tune') return null;
  mkdirSync(dirname(file), { recursive: true });
  const before = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter((line) => line.split('\t')[1] === result.set).length : 0;
  appendFileSync(file, `${new Date().toISOString()}\t${result.set}\t${result.descriptions}\t${result.correct}/${result.prompts}\t${label}\n`);
  return before + 1;
}
