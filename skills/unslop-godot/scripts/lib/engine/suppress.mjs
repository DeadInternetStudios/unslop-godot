// `# unslop:ignore D003` (`; ` in scenes, `// ` in shaders) on a line, or alone on the line above it, silences
// that rule there. `# unslop:ignore-file V012` in the first five lines
// silences it for the whole file. Ids are comma separated; `*` wildcards work.

import { idMatches } from '../rules/registry.mjs';

const LINE = /(?:[#;]|\/\/)\s*unslop:ignore(?!-file)(?:[ \t]+([A-Za-z0-9_*?,\t ]+))?/;
const FILE = /(?:[#;]|\/\/)\s*unslop:ignore-file(?:[ \t]+([A-Za-z0-9_*?,\t ]+))?/;

function parseIds(text) {
  if (!text) return ['*'];
  const ids = text.split(/[,\s]+/).filter(Boolean);
  return ids.length ? ids : ['*'];
}

export function parseSuppressions(file) {
  const lineEntries = []; // { ids, line, appliesTo: Set<number>, used: Set<string> }
  const fileEntries = [];
  const lines = file.lineStarts;
  const blank = (line) => file.lineText(line).trim() === '';

  for (const c of file.comments) {
    const fm = FILE.exec(c.text);
    if (fm && c.line <= 5) {
      fileEntries.push({ ids: parseIds(fm[1]), line: c.line, used: new Set() });
      continue;
    }
    const lm = LINE.exec(c.text);
    if (!lm) continue;
    const applies = new Set([c.line]);
    if (c.standalone) {
      let next = c.line + 1;
      while (next <= lines.length && blank(next)) next++;
      applies.add(next);
    }
    lineEntries.push({ ids: parseIds(lm[1]), line: c.line, applies, used: new Set() });
  }

  return {
    match(id, line) {
      for (const entry of fileEntries) {
        if (entry.ids.some((p) => p === '*' || idMatches(p, id))) {
          entry.used.add(id);
          return { kind: 'file', line: entry.line };
        }
      }
      for (const entry of lineEntries) {
        if (!entry.applies.has(line)) continue;
        if (entry.ids.some((p) => p === '*' || idMatches(p, id))) {
          entry.used.add(id);
          return { kind: 'line', line: entry.line };
        }
      }
      return null;
    },
    unused() {
      const out = [];
      for (const entry of [...fileEntries, ...lineEntries]) {
        if (entry.used.size === 0) out.push({ line: entry.line, ids: entry.ids });
      }
      return out;
    },
  };
}
