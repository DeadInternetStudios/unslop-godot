// A small argument parser: `--flag`, `--key value`, `--key=value`, `-k value`,
// repeated keys collect into arrays, everything else is positional.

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

export function parseArgs(argv, spec = {}) {
  const flags = new Set([...(spec.flags ?? []), ...EVERYWHERE]);
  const known = spec.known ? [...spec.known, ...(spec.multi ?? []), ...EVERYWHERE] : null;
  const multi = new Set(spec.multi ?? []);
  const short = spec.short ?? {};
  const out = { _: [], opts: {} };
  const set = (key, value) => {
    if (multi.has(key)) (out.opts[key] ??= []).push(...String(value).split(',').filter(Boolean));
    else out.opts[key] = value;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') { out._.push(...argv.slice(i + 1)); break; }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const key = (eq === -1 ? arg.slice(2) : arg.slice(2, eq)).replace(/-/g, '_');
      const refuseUnknown = () => { if (known && !known.includes(key) && !flags.has(key)) throw new Error(unknownOption(key, new Set([...known, ...flags]))); };
      if (eq !== -1) { refuseUnknown(); set(key, arg.slice(eq + 1)); continue; }
      if (flags.has(key)) { out.opts[key] = true; continue; }
      refuseUnknown();
      const next = argv[i + 1];
      if (next === undefined || (next.startsWith('--') && next.length > 2)) {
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
    out._.push(arg);
  }
  return out;
}
