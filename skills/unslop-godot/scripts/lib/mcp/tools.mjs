// The tools the MCP server offers. Each one runs the command line's own command in this process and
// hands back what that command printed, so the server and the terminal can never disagree.

import { statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { check } from '../cli/commands/check.mjs';
import { explain } from '../cli/commands/explain.mjs';
import { fix } from '../cli/commands/fix.mjs';
import { lookup } from '../cli/commands/lookup.mjs';
import { playtest } from '../cli/commands/playtest.mjs';
import { probe } from '../cli/commands/probe.mjs';
import { report } from '../cli/commands/report.mjs';
import { scan } from '../cli/commands/scan.mjs';
import { upgrade } from '../cli/commands/upgrade.mjs';
import { version } from '../cli/commands/version.mjs';
import { invocation } from '../cli/context.mjs';
import { io } from '../cli/io.mjs';
import { findProjectRoot } from '../project/project.mjs';
import { printable } from '../util/printable.mjs';

/** Run `fn` with the commands' output collected instead of printed. */
export async function capture(fn) {
  const out = [];
  const err = [];
  const saved = { out: io.out, err: io.err };
  io.out = (chunk) => { out.push(String(chunk)); };
  io.err = (chunk) => { err.push(String(chunk)); };
  try {
    const code = await fn();
    return { code, out: out.join(''), err: err.join('') };
  } catch (err2) {
    return { code: 2, out: out.join(''), err: `${err.join('')}${err2?.message ?? err2}\n` };
  } finally {
    io.out = saved.out;
    io.err = saved.err;
  }
}

const str = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);
const strings = (value) => (Array.isArray(value) ? value.map(String).filter(Boolean) : typeof value === 'string' && value.trim() ? [value.trim()] : []);
const csv = (flag, value) => {
  const list = strings(value);
  return list.length ? [`--${flag}`, list.join(',')] : [];
};
const flag = (name, on) => (on === true ? [`--${name}`] : []);
const option = (name, value) => (value === undefined || value === null || value === '' ? [] : [`--${name}`, String(value)]);

const PROJECT = { type: 'string', description: 'The Godot project folder (the one with project.godot), or a file in it. Default: the folder the server was started in.' };
const GODOT = { type: 'string', description: 'Answer for this Godot version, for example "4.3". Default: the version in project.godot.' };
const FORMAT = { type: 'string', enum: ['text', 'json'], description: 'text (default) is written to be read. json is the same answer as a document for a program to parse, and it is longer: ask for one of the two, not both.' };
const TIMEOUT = { type: 'number', description: 'Seconds to wait for each engine run. Default: 120 for check, 60 for probe.' };
const PLAYTEST_TIMEOUT = { type: 'number', minimum: 5, maximum: 600, default: 60, description: 'Seconds to wait for each engine run. Default: 60.' };
const PLAYTEST_STEPS = {
  type: 'array',
  items: { type: 'string', minLength: 1, maxLength: 512 },
  maxItems: 64,
  description: 'Ordered steps. Use "click Play" or "see Hello, world" with exact text or an absolute /root/... Control path, "press ui_accept" for an InputMap action, "scene res://menu.tscn" to check the current scene, "paused true" or "paused false", and "wait 30" for 1 to 600 frames at 60 FPS. Pair a click, which checks that the button emits pressed, with a later outcome assertion. Omit steps or pass [] to inspect the scene, visible text and buttons.',
};
const MESSAGE_LIMIT = 2_000_000;
const BINARY = { type: 'string', description: 'The Godot executable to use. Default: the one that matches the project.' };

// The command line's advice names flags; a model calling a tool has arguments.
const FOR_TOOLS = [
  [/([Rr])un the same command again with --backup \(it copies the files first\)\. --allow-dirty writes with no way back\./, (_, r) => `${r === 'R' ? 'Call' : 'call'} this tool again with backup set to true: it copies the files first, so nothing is lost.`],
  [/To see the change first: .*fix --dry-run.*$/m, 'To see the change first, call this tool again with apply set to false.'],
];
const inToolWords = (text) => FOR_TOOLS.reduce((t, [pattern, words]) => t.replace(pattern, words), text);

// A text result prints the commands of the command line. A host with no shell reads this line to turn each one into a call.
const AS_CALLS = 'The commands above are calls here, not shell lines: scan is unslop_scan; fix --dry-run is unslop_fix; fix is unslop_fix with apply true (--tier review is tier "review", --backup is backup true); report is unslop_report; explain <id> is unslop_explain with rule. restore, backup and init have no tool: ask the person to run them.';
const printsCommands = (text) => text.includes(`${invocation()} `);

/** Turn a finished command into a tool result. Exit codes 0 and 1 are answers; 2 is a failure. `meaning` says what 1 means for this command. */
export function result(done, format, meaning = 'the command found something', { jsonErrorCode } = {}) {
  const failed = done.code !== 0 && done.code !== 1;
  const text = inToolWords(printable((failed ? (done.err || done.out) : done.out).trim() || (done.err.trim() || '(nothing was printed)'))); // a host may show this on a terminal
  if (format === 'json' && (!failed || (jsonErrorCode !== undefined && done.code === jsonErrorCode))) {
    try {
      const structured = JSON.parse(done.out);
      return { text: failed ? text : done.out.trim(), structured, isError: failed, code: done.code };
    } catch {
      // not JSON after all: fall through to the text
    }
  }
  if (failed) return { text, isError: true, code: done.code };
  const calls = printsCommands(text) ? `\n${AS_CALLS}` : '';
  return { text: `${text}${calls}${done.code === 1 ? `\n(exit code 1: ${meaning})` : ''}`, isError: false, code: done.code };
}

// A host meters every character it is handed, and some cut or refuse a long answer. A scan whose sheet is longer than this arrives as the list.
export const LONG_SHEET = 40_000;

/**
 * The scan as a list for an answer that is too long: the counts, one line for each finding, and how to ask for the detail of the
 * ones to work on. A list that is still too long is cut at a line, and says how many findings it leaves out.
 */
async function asList(full, command, budget) {
  const list = await capture(command);
  if (list.code !== full.code || !list.out.trim()) return full;
  const counts = /^\d+ findings? \(.*$/m.exec(full.out)?.[0];
  const lines = list.out.trim().split('\n');
  const head = `${counts ? `${counts}\n` : ''}The full sheet is ${full.out.length.toLocaleString('en-US')} characters, too long for one answer, so this is the list: one line for each finding, with no reasons and no fix lines. Call unslop_scan again with files set to the files you work on, and each finding comes with why it breaks and how to fix it.\n\n`;
  let used = head.length + 120; // room for the line that counts what is left out
  let shown = 0;
  while (shown < lines.length && used + lines[shown].length + 1 <= budget) used += lines[shown++].length + 1;
  const rest = lines.length - shown;
  return { ...list, out: `${head}${lines.slice(0, shown).join('\n')}${rest ? `\n...and ${rest} more ${rest === 1 ? 'finding is' : 'findings are'} not listed here. Ask for part of the project with files.` : ''}\n` };
}

/** The arguments a call gave that the tool does not take, as the one line that says which ones it does. Null when every argument is known. */
function unknownArguments(spec, args) {
  const known = Object.keys(spec.inputSchema.properties ?? {});
  const extra = Object.keys(args).filter((key) => !known.includes(key));
  if (!extra.length) return null;
  const hint = extra.includes('path') && known.includes('project') ? ' The folder goes in project.' : '';
  return `unknown argument${extra.length === 1 ? '' : 's'} ${extra.map((key) => `"${key}"`).join(', ')}: ${spec.name} takes ${known.join(', ')}.${hint} Nothing was run.`;
}

/** The line `fix` prints when it has changed files. A call that found nothing to fix, or refused, prints none of it. */
const WROTE = /^Fixed \d+ findings? in \d+ files?\.$/m;

/** The project a call that wrote has changed, as a line a model reads before the result: the folder the server started in is easy to forget. */
function projectLine(args) {
  const start = resolve(str(args.project) ?? process.cwd());
  let folder = start;
  try {
    if (statSync(start).isFile()) folder = dirname(start);
  } catch { /* a path that is not there: the command says so */ }
  return `Project: ${findProjectRoot(folder) ?? start}\n`;
}

function tool(spec, build, command, { budget = 0, jsonErrorCode } = {}) {
  return {
    ...spec,
    annotations: { title: spec.title, ...spec.annotations },
    async run(args) {
      const unknown = unknownArguments(spec, args);
      if (unknown) return { text: unknown, isError: true };
      const format = args.format === 'json' ? 'json' : 'text';
      const argv = build(args);
      if (argv.error) return { text: argv.error, isError: true };
      let done = await capture(() => command([...argv, ...(format === 'json' ? ['--json'] : [])]));
      if (budget && format === 'text' && !args.short && done.out.length > budget) done = await asList(done, () => command([...argv, '--short']), budget);
      const answer = result(done, format, spec.exitOne, { jsonErrorCode });
      return !answer.structured && spec.namesProject?.(args, done) ? { ...answer, text: `${projectLine(args)}${answer.text}` } : answer;
    },
  };
}

function playtestArgs(args) {
  const argv = [];
  for (const key of ['project', 'godot', 'binary', 'scene']) {
    const value = args[key];
    if (value === undefined) continue;
    if (!str(value) || value.includes('\0')) return { error: `${key} needs a nonempty string without NUL characters.` };
    argv.push(`--${key}=${value}`);
  }
  const { timeout, steps, format } = args;
  if (timeout !== undefined) {
    const { minimum, maximum } = PLAYTEST_TIMEOUT;
    if (!Number.isFinite(timeout) || timeout < minimum || timeout > maximum) return { error: `timeout needs a number of seconds from ${minimum} to ${maximum}.` };
    argv.push(`--timeout=${timeout}`);
  }
  if (format !== undefined && !FORMAT.enum.includes(format)) return { error: 'format takes "text" or "json".' };
  if (steps !== undefined) {
    const { maxItems, items } = PLAYTEST_STEPS;
    if (!Array.isArray(steps) || steps.length > maxItems) return { error: `steps needs an array of up to ${maxItems} strings.` };
    for (const step of steps) {
      if (!str(step) || step.length > items.maxLength || step.includes('\0')) {
        return { error: `Each step in steps needs a nonempty string of up to ${items.maxLength} characters without NUL characters.` };
      }
      argv.push(`--step=${step}`);
    }
  }
  return argv;
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
// Scan, check and probe leave the code alone, and each writes `.unslop/state.json` into the project for `unslop_report`.
const KEEPS_NOTES = { ...READ_ONLY, readOnlyHint: false };

export function buildTools() {
  return [
    tool({
      name: 'unslop_version',
      title: 'Godot version of the project',
      description: 'Read the project target and compare installed Godot versions. Only use on trusted projects. Discovery runs executables with --version, including godot_path from .unslop.toml. For static inspection use unslop_scan.',
      inputSchema: { type: 'object', properties: { project: PROJECT, godot: GODOT, format: FORMAT }, additionalProperties: false },
      annotations: { ...READ_ONLY, readOnlyHint: false },
    }, (a) => [...(str(a.project) ? ['--project', str(a.project)] : []), ...option('godot', str(a.godot))], version),

    tool({
      name: 'unslop_scan',
      title: 'Scan Godot code for mistakes',
      description: 'Find the mistakes AI assistants make in Godot code: APIs that do not exist or are newer than the project, Godot 3 code in a Godot 4 project, frame-rate and delta bugs, physics changes in signal callbacks, missing input actions and node paths, and more. Each finding says where, why it breaks and the fix. Use `files` after an edit to look at what changed. A project with a great many findings answers with the list, one line each, because a whole sheet would be too long: ask again with `files` for the ones you work on. Keeps its notes in the project\'s .unslop folder; the code is not touched.',
      inputSchema: {
        type: 'object',
        properties: {
          project: PROJECT,
          files: { type: 'array', items: { type: 'string' }, description: 'Only these files, relative to the project (res:// paths work too).' },
          changed: { type: 'boolean', description: 'Only the files git says changed since the last commit.' },
          only: { type: 'array', items: { type: 'string' }, description: 'Run only these rules or families, for example ["V010", "D*"].' },
          skip: { type: 'array', items: { type: 'string' }, description: 'Skip these rules.' },
          min_confidence: { type: 'string', enum: ['high', 'medium', 'context', 'judgment'], description: 'Hide findings the scanner is less sure of than this. high: wrong as written. medium: likely wrong, marked "(likely)" in the text. context: wrong or fine depending on the rest of the game, marked "(context)". judgment: a design opinion, listed as an advisory. Read a medium or context finding before you act on it.' },
          verbose: { type: 'boolean', description: 'Give the reason on every finding, not once per rule.' },
          short: { type: 'boolean', description: 'One line for each finding (file, line, severity, rule and message), with no fix lines and no reasons. A long scan is much shorter this way: take the list first, then ask again with `files` for the findings you will work on.' },
          godot: GODOT,
          format: FORMAT,
        },
        additionalProperties: false,
      },
      annotations: KEEPS_NOTES,
    }, (a) => [
      ...(str(a.project) ? [str(a.project)] : []), ...csv('files', a.files), ...csv('only', a.only), ...csv('skip', a.skip),
      ...flag('changed', a.changed), ...flag('verbose', a.verbose), ...flag('short', a.short), ...option('min-confidence', str(a.min_confidence)), ...option('godot', str(a.godot)),
      '--fail-on', 'never',
    ], scan, { budget: LONG_SHEET }),

    tool({
      name: 'unslop_upgrade',
      title: 'Compare two Godot releases on the same project',
      description: 'Before upgrading, or to diagnose a regression after an upgrade, compare the code as it stands against two releases. Lists new findings separately from existing problems and findings that disappear. Leaves project files and report history alone. Static by default. Only enable engine for trusted projects because it loads a copy in each matching Godot binary.',
      inputSchema: {
        type: 'object',
        properties: {
          project: PROJECT,
          to: { type: 'string', description: 'Destination Godot release, for example "4.8".' },
          from: { type: 'string', description: 'Original release, for example "4.7". Defaults to the project target.' },
          engine: { type: 'boolean', description: 'Also compare engine loads on separate copies. Requires both stable engines.' },
          format: FORMAT,
        },
        required: ['to'],
        additionalProperties: false,
      },
      exitOne: 'new errors or incomplete script parsing',
      annotations: { ...READ_ONLY, readOnlyHint: false },
    }, (a) => {
      if (!str(a.to)) return { error: 'Give to as a Godot release, for example "4.8".' };
      if (a.from !== undefined && !str(a.from)) return { error: 'Give from as a Godot release, for example "4.7".' };
      if (a.project !== undefined && !str(a.project)) return { error: 'Give project as a nonempty path or omit it to use the current folder.' };
      if (a.engine !== undefined && typeof a.engine !== 'boolean') return { error: 'engine takes true or false.' };
      return [`--to=${str(a.to)}`, ...(a.from ? [`--from=${str(a.from)}`] : []), ...(a.project ? [`--project=${a.project}`] : []), ...flag('engine', a.engine)];
    }, upgrade),

    tool({
      name: 'unslop_fix',
      title: 'Fix what the scan found',
      description: 'Apply the safe fixes of a scan (renames, typed-code repairs and the like), or show them. By default nothing is written: you get the diff. Set apply to true to write: it changes files in the project, and when it wrote, the first line of the answer names the project. tier "review" adds the fixes that change behaviour (delta, signals); make those one at a time and say why. It refuses to write when git has uncommitted changes unless backup is true, and it never touches addons/, .godot/, *.import, *.uid or project.godot.',
      inputSchema: {
        type: 'object',
        properties: {
          project: PROJECT,
          files: { type: 'array', items: { type: 'string' }, description: 'Only fix these files.' },
          only: { type: 'array', items: { type: 'string' }, description: 'Only these rules, for example ["V001"].' },
          skip: { type: 'array', items: { type: 'string' }, description: 'Skip these rules.' },
          tier: { type: 'string', enum: ['auto', 'review'], description: 'auto (default) is mechanical and keeps behaviour; review also applies fixes that change behaviour.' },
          apply: { type: 'boolean', description: 'Write the fixes. Default false: only show the diff.' },
          backup: { type: 'boolean', description: 'Copy the files into .unslop/backups first, so a dirty git tree is no obstacle.' },
          godot: GODOT,
          format: FORMAT,
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      namesProject: (a, done) => a.apply === true && WROTE.test(done.out),
    }, (a) => [
      ...(str(a.project) ? [str(a.project)] : []), ...csv('files', a.files), ...csv('only', a.only), ...csv('skip', a.skip), ...option('tier', str(a.tier)),
      ...(a.apply === true ? [] : ['--dry-run']), ...flag('backup', a.backup), ...option('godot', str(a.godot)),
    ], fix),

    tool({
      name: 'unslop_check',
      title: 'Have a real Godot load the project',
      description: 'Copy the project, let a real Godot engine load every script and scene of the copy, and report what the engine said. No window opens and the code is not touched; the notes go in the project\'s .unslop folder. Needs a Godot binary (unslop_version says whether one was found). strict turns on the warnings that catch typed-code mistakes; deep also builds each scene.',
      inputSchema: {
        type: 'object',
        properties: { project: PROJECT, strict: { type: 'boolean' }, deep: { type: 'boolean' }, files: { type: 'array', items: { type: 'string' } }, binary: BINARY, timeout: TIMEOUT, godot: GODOT, format: FORMAT },
        additionalProperties: false,
      },
      annotations: KEEPS_NOTES,
    }, (a) => [
      ...(str(a.project) ? [str(a.project)] : []), ...flag('strict', a.strict), ...flag('deep', a.deep), ...csv('files', a.files),
      ...option('binary', str(a.binary)), ...option('timeout', a.timeout), ...option('godot', str(a.godot)),
    ], check),

    tool({
      name: 'unslop_probe',
      title: 'Play a scene at other frame rates',
      description: 'Play a scene on a copy of the project for a few seconds of game time, four times: at two frame rates and at two physics tick rates, with scripted key presses. It reports each node that ended up somewhere else, which means its speed depends on the frame rate or the tick rate, and names the rule that likely explains it. Use it when a game feels faster or slower on another computer. The code is not touched; the notes go in the project\'s .unslop folder. Needs a Godot binary.',
      inputSchema: {
        type: 'object',
        properties: {
          project: PROJECT,
          scene: { type: 'string', description: 'The scene to play, for example res://levels/level_1.tscn. Default: the main scene.' },
          seconds: { type: 'number', description: 'Game time to play, 1 to 30. Default 3.' },
          fps: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'The two frame rates to compare. Default [30, 144].' },
          ticks: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'The two physics tick rates to compare. Default [30, 120].' },
          actions: { type: 'string', description: 'Keys to press as input actions: "move_right:0-2,jump:0.5" holds move_right from 0 to 2 s and taps jump at 0.5 s. Default: hold the move-right action.' },
          track: { type: 'array', items: { type: 'string' }, description: 'Follow only these nodes (names or classes).' },
          binary: BINARY,
          timeout: TIMEOUT,
          godot: GODOT,
          format: FORMAT,
        },
        additionalProperties: false,
      },
      annotations: KEEPS_NOTES,
    }, (a) => {
      const two = (name, value) => (Array.isArray(value) && value.length === 2 ? [`--${name}`, value.join(',')] : []);
      return [
        ...(str(a.project) ? [str(a.project)] : []), ...option('scene', str(a.scene)), ...option('seconds', a.seconds), ...two('fps', a.fps), ...two('ticks', a.ticks),
        ...option('actions', str(a.actions)), ...csv('track', a.track), ...option('binary', str(a.binary)), ...option('timeout', a.timeout), ...option('godot', str(a.godot)),
        '--fail-on', 'never',
      ];
    }, probe),

    tool({
      name: 'unslop_playtest',
      title: 'Inspect and test a Godot game flow',
      description: 'Use only with trusted projects and engines. The engine executes game code on a temporary copy. Inspect the current scene, visible text and buttons, or run ordered UI steps and assertions. Use it to verify a flow such as starting a game from its menu. Leaves report history alone.',
      inputSchema: {
        type: 'object',
        properties: {
          project: PROJECT,
          godot: GODOT,
          binary: BINARY,
          timeout: PLAYTEST_TIMEOUT,
          scene: { type: 'string', description: 'The scene to start in, for example res://menu.tscn. Default: the main scene.' },
          steps: PLAYTEST_STEPS,
          format: FORMAT,
        },
        additionalProperties: false,
      },
      exitOne: 'a step failed or the game reported an error',
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    }, playtestArgs, playtest, { jsonErrorCode: 2 }),

    tool({
      name: 'unslop_lookup',
      title: 'Does this Godot name exist?',
      description: 'Look up a class, member, annotation or function of Godot: whether it exists in the project\'s version, since which version, what replaced it if it was removed, and the nearest names when it is misspelled. Use it before you write a Godot API you are not sure of. Your memory mixes Godot 3, several Godot 4 versions and things that never existed.',
      inputSchema: {
        type: 'object',
        properties: { name: { type: 'string', description: 'For example "move_and_slide", "CharacterBody2D.up_direction", "@export_range".' }, project: PROJECT, godot: GODOT, format: FORMAT },
        required: ['name'],
        additionalProperties: false,
      },
      exitOne: 'the facts have no such name',
      annotations: READ_ONLY,
    }, (a) => (str(a.name) ? [str(a.name), ...(str(a.project) ? ['--project', str(a.project)] : []), ...option('godot', str(a.godot))] : { error: 'name is needed: the Godot class, member or annotation to look up.' }), lookup),

    tool({
      name: 'unslop_explain',
      title: 'Explain a rule or a message from Godot',
      description: 'Two questions. With `rule`: why a rule exists, what it finds, an example of the mistake and its fix; pass the id a scan printed, for example "V013". With `message`: what text from Godot means, what usually causes it and what to change. Paste what the game printed when it ran or when a script failed to load, one message or the whole log (ERROR, SCRIPT ERROR and WARNING lines, Parse Error text, the editor\'s debugger lines). Lines that are not messages are ignored. A message that follows from another says so, and the answer names the rules whose scan finds the same mistake in code. Give `project` to see the line of code a message names.',
      inputSchema: {
        type: 'object',
        properties: {
          rule: { type: 'string', description: 'A rule id such as V013 or D002.' },
          message: { type: 'string', maxLength: MESSAGE_LIMIT, description: 'What Godot printed: one message or a whole log, as it came out. For example: SCRIPT ERROR: Invalid call. Nonexistent function \'instance\' in base \'PackedScene\'.' },
          project: PROJECT,
          godot: GODOT,
          format: FORMAT,
        },
        additionalProperties: false,
      },
      exitOne: 'nothing in the text is a message the tool knows',
      annotations: READ_ONLY,
    }, (a) => {
      const message = typeof a.message === 'string' && a.message.trim() ? a.message : null;
      if (message && str(a.rule)) return { error: 'Give a rule or a message, not both.' };
      if (message) {
        if (message.length > MESSAGE_LIMIT) return { error: `The message is longer than ${MESSAGE_LIMIT} characters. Send the lines around the first error.` };
        // A text that begins with a dash would be read as an option.
        return [/^\s*-/.test(message) ? `\n${message}` : message, ...(str(a.project) ? ['--project', str(a.project)] : []), ...option('godot', str(a.godot))];
      }
      if (str(a.rule)) return [str(a.rule)];
      return { error: 'rule or message is needed: a rule id such as V013, or the text Godot printed.' };
    }, explain),

    tool({
      name: 'unslop_report',
      title: 'Report what was fixed and what needs a person',
      description: 'The closing report of a session: what was fixed, what needs the user, and how it was checked (engine-verified, statically-verified or unverified). Paste it as it is and add at most two sentences. It ends the session unless keep is true.',
      inputSchema: { type: 'object', properties: { project: PROJECT, keep: { type: 'boolean', description: 'Do not end the session.' }, godot: GODOT, format: FORMAT }, additionalProperties: false },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    }, (a) => [...(str(a.project) ? ['--project', str(a.project)] : []), ...flag('keep', a.keep), ...option('godot', str(a.godot))], report),
  ];
}
