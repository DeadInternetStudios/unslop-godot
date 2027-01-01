import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';

const MAX_FILE_BYTES = 64 * 1024;
const MAX_STEPS = 64;
const MAX_STEP_LENGTH = 512;
const VERBS = ['click', 'see', 'press', 'scene', 'paused', 'wait'];

function readPlanFile(path, source) {
  if (typeof path !== 'string' || path.trim() === '') throw new Error('--plan needs a file path.');
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new Error(`${source} must be a regular file.`);
    if (stat.size > MAX_FILE_BYTES) throw new Error(`${source} exceeds 64 KiB.`);

    // Read one byte past the limit so a file that grows during the read is also bounded.
    const buffer = Buffer.alloc(MAX_FILE_BYTES + 1);
    let length = 0;
    while (length < buffer.length) {
      const read = readSync(fd, buffer, length, buffer.length - length, null);
      if (read === 0) break;
      length += read;
    }
    if (length > MAX_FILE_BYTES) throw new Error(`${source} exceeds 64 KiB.`);
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length));
  } catch (error) {
    if (error.code === 'ERR_ENCODING_INVALID_ENCODED_DATA') {
      throw new Error(`${source} must contain UTF-8 text.`, { cause: error });
    }
    if (!error.code) throw error;
    throw new Error(`${source} could not be read (${error.code}).`, { cause: error });
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function scenePath(value) {
  if (!value.startsWith('res://') || !/\.(?:tscn|scn)$/.test(value)) return false;
  const path = value.slice('res://'.length);
  return !/[\\:]/.test(path) && path.split('/').every((part) => part && part !== '.' && part !== '..');
}

function parseStep(line, source) {
  if (line.length > MAX_STEP_LENGTH) throw new Error(`${source} exceeds ${MAX_STEP_LENGTH} characters.`);
  const [, verb, rawValue = ''] = /^[ \t]*(\S+)(?:[ \t]+([\s\S]*))?$/.exec(line) ?? [];
  if (!VERBS.includes(verb)) {
    const start = verb === undefined ? 'needs a step' : `starts with the unknown verb ${JSON.stringify(verb)}`;
    throw new Error(`${source} ${start}. Use ${VERBS.slice(0, -1).join(', ')} or ${VERBS.at(-1)}.`);
  }
  if (/\p{Cc}/u.test(rawValue)) throw new Error(`${source} contains a control character in its value.`);
  const value = rawValue.trim();
  if (value === '') throw new Error(`${source} needs a value after ${verb}.`);
  if (verb === 'paused' && value !== 'true' && value !== 'false') {
    throw new Error(`${source} takes true or false after paused.`);
  }
  if (verb === 'wait' && (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 600)) {
    throw new Error(`${source} takes a whole number of frames from 1 to 600 after wait.`);
  }
  if (verb === 'scene' && !scenePath(value)) {
    throw new Error(`${source} needs a res:// path to a .tscn or .scn scene in the project.`);
  }
  return { verb, value };
}

/** Read the ordered steps from the CLI options. An empty array asks the engine to inspect the scene. */
export function parsePlaytestPlan({ plan, step } = {}) {
  const fromFile = plan !== undefined;
  if (fromFile && step !== undefined) throw new Error('Use either --plan or --step for one playtest.');
  const source = fromFile ? `--plan ${JSON.stringify(plan)}` : '--step';
  const lines = fromFile ? readPlanFile(plan, source).split(/\r?\n/) : (step ?? []);
  const steps = [];
  for (const [index, line] of lines.entries()) {
    if (fromFile && (line.trim() === '' || line.trimStart().startsWith('#'))) continue;
    if (steps.length === MAX_STEPS) throw new Error(`${source} takes at most ${MAX_STEPS} steps.`);
    const position = fromFile ? `line ${index + 1}` : index + 1;
    steps.push(parseStep(line, `${source} ${position}`));
  }
  if (fromFile && steps.length === 0) throw new Error(`${source} needs at least one step.`);
  return steps;
}
