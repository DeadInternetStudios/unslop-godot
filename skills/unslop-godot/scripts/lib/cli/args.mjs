// A small argument parser: `--flag`, `--key value`, `--key=value`, `-k value`,
// repeated keys collect into arrays, everything else is positional.

// Every command takes these, so a model that adds `--no-color` to any of them is not refused.
const EVERYWHERE = ['no_color', 'color'];

export function parseArgs(argv, spec = {}) {
  const flags = new Set([...(spec.flags ?? []), ...EVERYWHERE]);
  const known = spec.known ? [...spec.known, ...EVERYWHERE] : null;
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
      if (eq !== -1) { set(key, arg.slice(eq + 1)); continue; }
      if (flags.has(key)) { out.opts[key] = true; continue; }
      const next = argv[i + 1];
      if (next === undefined || (next.startsWith('--') && next.length > 2)) {
        if (known && !known.includes(key)) throw new Error(`unknown option --${key.replace(/_/g, '-')}`);
        out.opts[key] = true;
        continue;
      }
      if (known && !known.includes(key) && !flags.has(key)) throw new Error(`unknown option --${key.replace(/_/g, '-')}`);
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
