// Does every Godot 4 name a piece of advice puts inside backticks exist in Godot 4?
//
// Advice is hand-written, so it can send a reader to a name that does not exist, which is the
// mistake this tool exists to catch. tests/godot3.test.mjs checks the advice rows with this, and
// tools/build-godot3-sheet.mjs refuses to print a row it flags.

import { lookup } from '../../skills/unslop-godot/scripts/lib/lookup.mjs';

/** Names that the text mentions on purpose: the Godot 3 way, or a placeholder for the reader's own code. */
export const OLD_WORDS = new Set(['MODE_STATIC', 'xform', 'xform_inv', 'rotating', 'rset']);
const KEYWORDS = new Set(['func', 'var', 'const', 'class_name', 'extends', 'await', 'signal', 'static', 'enum', 'set', 'get']);
const PLACEHOLDERS = new Set(['set_hp', 'get_hp', 'final_value', 'peer_id', 'get_open_error']);

/**
 * `allowed` holds names the text may use that are not in the class reference: a project setting, a
 * key of project.godot, a warning code.
 * @returns {string[]} one line for each name in `text` that Godot `facts.target` does not have
 */
export function unknownGodot4Names(facts, text, label, allowed = new Set()) {
  const problems = [];
  const classKnown = (n) => !!facts.classInfo(n) || facts.hasClass(n) || !!facts.resolveGlobal(n);
  for (const [, snippet] of text.matchAll(/`([^`]+)`/g)) {
    const code = snippet.replace(/"[^"]*"/g, '""').replace(/[$%][A-Za-z_]\w*/g, '').replace(/\b(func|var|class_name)\s+\w+(\(\))?/g, '$1'); // the reader's own names are not Godot's
    for (const [path] of code.matchAll(/@?[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*(?:\(\))?/g)) {
      const bare = path.replace(/\(\)$/, '');
      if (KEYWORDS.has(bare) || allowed.has(bare)) continue;
      if (bare.startsWith('@')) {
        const hit = lookup(bare, { facts });
        if (!hit.found) problems.push(`${label}: ${bare}: no such annotation`);
        else if (!hit.existsInTarget) problems.push(`${label}: ${bare}: not in Godot ${facts.target.label}`);
        continue;
      }
      const parts = bare.split('.');
      const head = parts[0];
      if (OLD_WORDS.has(head) || PLACEHOLDERS.has(head) || allowed.has(head)) continue;
      if (/^[A-Z]/.test(head) && classKnown(head)) {
        if (parts[1] && parts[1] !== 'new' && !facts.history(`${head}.${parts[1]}`).known && !facts.resolve(head, parts[1])) problems.push(`${label}: ${bare}: ${head} has no ${parts[1]}`);
      } else if (/^[A-Z][a-z]/.test(head)) {
        problems.push(`${label}: ${bare}: no class ${head}`);
      } else if (/^[A-Z][A-Z0-9_]+$/.test(head)) {
        if (!facts.resolveGlobal(head) && !facts.memberExists(head)) problems.push(`${label}: ${head}: no such constant`);
      } else if (/\(\)$/.test(path) && parts.length === 1) {
        if (!facts.resolveGlobal(head) && !facts.memberExists(head)) problems.push(`${label}: ${path}: no such function`);
      } else if (parts.length === 1 && /^[a-z]+(_[a-z0-9]+)+$/.test(head) && head.length > 5) {
        // a property or method named in running text: it has to be a real member of something
        if (!facts.memberExists(head) && !facts.resolveGlobal(head)) problems.push(`${label}: ${head}: no class has it`);
      }
    }
  }
  return problems;
}
