// A small argument parser: `--flag`, `--key value`, `--key=value`, `-k value`,
// list and repeatable options collect into arrays, everything else is positional.

// Every command takes these, so a model that adds `--no-color` to any of them is not refused.
export const EVERYWHERE = ['no_color', 'color'];

/** The nearest option the command has, when the typo is a letter or two off. */
function nearest(key, options) {
  const distance = (a, b) => {
    const row = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      let diagonal = row[0];
      row[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const above = row[j];
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
        diagonal = above;
      }
    }
    return row[b.length];
  };
  const best = [...options].map((o) => ({ o, d: distance(key, o) })).sort((x, y) => x.d - y.d)[0];
  return best && best.d <= 2 ? best.o : null;
}

// Names a person or a model reaches for when the option is --godot. They are refused like any other
// unknown option, but the refusal says which one to use (`--version` alone prints the tool's own version).
const MEANT_GODOT = new Set(['version', 'godot_version', 'target', 'target_version', 'engine', 'engine_version']);

function unknownOption(key, options) {
  const dashed = (k) => `--${k.replace(/_/g, '-')}`;
  if (MEANT_GODOT.has(key) && new Set(options).has('godot')) return `unknown option ${dashed(key)}. Did you mean --godot? It sets the Godot version to answer for, for example --godot 4.3.`;
  const guess = nearest(key, options);
  return `unknown option ${dashed(key)}${guess ? `. Did you mean ${dashed(guess)}?` : ''}`;
}

// An option that takes a value and gets none (`--godot` last, or `--only --json`) is refused with one sentence.
// These four have their own sentence, written where the value is checked, that lists what they take.
const OWN_REFUSAL = new Set(['log', 'min_confidence', 'fail_on', 'width']);
const EXAMPLE = { godot: ' a Godot version, for example --godot 4.3', project: ' a folder, for example --project ../mygame' };

function missingValue(key, spec) {
  return `--${key.replace(/_/g, '-')} needs${EXAMPLE[key] ?? ' a value'}.${EXAMPLE[key] ? '' : ` ${spec.command} --help says what it takes.`}`;
}

/** How a list is written, for the word that follows the value of a list option (`--files a.gd b.gd`): the usual slip. */
export function listHint(option) {
  return option ? ` Write a list as one value, with commas: --${option.replace(/_/g, '-')} a,b.` : '';
}

/** More words than the command takes is a mistake, not something to ignore: `scan . extra` would otherwise run as `scan .`. */
function tooMany(spec, words, afterList) {
  return `${spec.command} takes ${spec.takes}, not "${words[spec.max]}".${listHint(afterList.get(spec.max))}`;
}

export function parseArgs(argv, spec = {}) {
  const flags = new Set([...(spec.flags ?? []), ...EVERYWHERE]);
  const known = spec.known ? [...spec.known, ...(spec.multi ?? []), ...(spec.repeat ?? []), ...EVERYWHERE] : null;
  const multi = new Set(spec.multi ?? []);
  const repeat = new Set(spec.repeat ?? []);
  const short = spec.short ?? {};
  const afterList = new Map(); // position of a word -> the list option whose value came just before it
  const out = { _: [], opts: {}, afterList };
  let lastList = null;
  const set = (key, value) => {
    if (spec.once?.includes(key) && Object.hasOwn(out.opts, key)) throw new Error(`--${key.replace(/_/g, '-')} can only be used once.`);
    if (multi.has(key)) (out.opts[key] ??= []).push(...String(value).split(',').filter(Boolean));
    else if (repeat.has(key)) (out.opts[key] ??= []).push(value);
    else out.opts[key] = value;
    lastList = multi.has(key) ? key : null;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const prior = lastList; // the list option whose value was the argument before this one, if any
    lastList = null;
    if (arg === '--') { out._.push(...argv.slice(i + 1)); break; }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const key = (eq === -1 ? arg.slice(2) : arg.slice(2, eq)).replace(/-/g, '_');
      const refuseUnknown = () => { if (known && !known.includes(key) && !flags.has(key)) throw new Error(unknownOption(key, new Set([...known, ...flags]))); };
      const wantsValue = () => known && !flags.has(key) && !OWN_REFUSAL.has(key);
      if (eq !== -1) {
        refuseUnknown();
        if (arg.length === eq + 1 && wantsValue()) throw new Error(missingValue(key, spec));
        set(key, arg.slice(eq + 1));
        continue;
      }
      if (flags.has(key)) { out.opts[key] = true; continue; }
      refuseUnknown();
      const next = argv[i + 1];
      if (next === '' && wantsValue()) throw new Error(missingValue(key, spec));
      if (next === undefined || (next.startsWith('--') && next.length > 2)) {
        if (wantsValue()) throw new Error(missingValue(key, spec));
        out.opts[key] = true;
        continue;
      }
      set(key, next);
      i++;
      continue;
    }
    if (arg.startsWith('-') && arg.length === 2 && short[arg[1]]) {
      const key = short[arg[1]];
      if (flags.has(key)) out.opts[key] = true;
      else { set(key, argv[i + 1]); i++; }
      continue;
    }
    if (prior) afterList.set(out._.length, prior);
    out._.push(arg);
  }
  if (spec.max !== undefined && out._.length > spec.max) throw new Error(tooMany(spec, out._, afterList));
  return out;
}
