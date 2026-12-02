#!/usr/bin/env node
// The routing eval of evals/PROTOCOL.md: does a model that reads only the names and descriptions of the skills
// pick unslop-godot for the messages it is for, and leave it alone for the others?
//
//   node tools/routing.mjs stage <dir> [--set tune|holdout|all] [--with <skills dir>,...]   prompts.json (no answers), skills.json, ask.md
//   node tools/routing.mjs score <dir> [--set ...] [--with ...] [--min <accuracy>] [--label <who answered>] [--json]
//
// `--with` puts the skill among every skill found in those folders (`~/.claude/skills`, say), to ask whether it is
// still the one a model picks when the list is as long as a real machine's. Give `score` the same folders.
//
// `score` reads <dir>/answers.json. The holdout set was written by a model that never saw the description. Each
// score of it is appended to evals/results/routing-looks.tsv, and a second look says so.

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadTriggers, recordLook, scoreRouting, skillsIn, stage } from './lib/routing.mjs';

const args = process.argv.slice(2);
const command = args.shift();
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const has = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const set = flag('--set') ?? 'tune';
const min = flag('--min');
const label = flag('--label') ?? '';
const withDirs = (flag('--with') ?? '').split(',').filter(Boolean);
const asJson = has('--json');
const dir = args[0] && resolve(args[0]);
const pct = (x) => (x === null ? 'n/a' : `${(x * 100).toFixed(0)}%`);

try {
  const extras = withDirs.flatMap((d) => skillsIn(resolve(d)));
  if (command === 'stage' && dir) {
    const made = stage(dir, { set, extras });
    console.log(`Staged ${made.prompts} messages and ${made.skills} skills in ${dir} (descriptions ${made.hash}).`);
    if (made.retired) console.log(`This set is retired: ${made.retired} A score of it is a tuned number.`);
  } else if (command === 'score' && dir) {
    const answersFile = join(dir, 'answers.json');
    if (!existsSync(answersFile)) throw new Error(`${answersFile} does not exist. Stage first, then have a model write it.`);
    const ids = JSON.parse(readFileSync(join(dir, 'ids.json'), 'utf8'));
    const result = scoreRouting(loadTriggers(), JSON.parse(readFileSync(answersFile, 'utf8')), { set, ids, extras });
    const look = recordLook(result, { label });
    if (asJson) console.log(JSON.stringify({ ...result, look }, null, 2));
    else {
      console.log(`${result.correct} of ${result.prompts} right (${pct(result.accuracy)}) on the ${set} set, descriptions ${result.descriptions}.`);
      if (result.retired) console.log(`This set is retired: ${result.retired} Its number is a tuned number.`);
      if (look) console.log(`This is look ${look} at the ${set} set.${look > 1 ? ' A second look is a tuned number, unless the protocol planned it.' : ''}`);
      for (const [name, c] of Object.entries(result.classes)) console.log(`  ${name.padEnd(16)} precision ${pct(c.precision).padStart(4)}  recall ${pct(c.recall).padStart(4)}  (${c.tp} right, ${c.fp} taken wrongly, ${c.fn} missed)`);
      if (result.unanswered.length) console.log(`No answer for: ${result.unanswered.join(', ')}.`);
      if (result.unlisted.length) console.log(`An answer that is not in the list (a typo scores as a miss): ${result.unlisted.map((u) => `${u.id} "${u.got}"`).join(', ')}.`);
      for (const w of result.wrong) console.log(`\nWrong ${w.id}: expected ${w.expect}, got ${w.got}${w.near ? ` (a near miss of ${w.near})` : ''}\n  ${w.text}`);
    }
    if (min !== null && result.accuracy < Number(min)) process.exitCode = 1;
  } else {
    console.error('usage: node tools/routing.mjs stage <dir> [--set tune|holdout|all] [--with <dir>,...] | score <dir> [--set ...] [--with ...] [--min <accuracy>] [--label <name>] [--json]');
    process.exitCode = 2;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
