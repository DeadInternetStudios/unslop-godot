// The files `init` writes besides the hooks: a rule for Cursor, a block in AGENTS.md for Codex, and
// the entry that starts the MCP server for each of the three. Everything here is a pure function
// from what is on disk to what should be there, so that `init` can promise two things: it never
// takes out a line somebody else wrote, and a second run finds nothing to do.

export const BLOCK_START = '<!-- unslop-godot:start -->';
export const BLOCK_END = '<!-- unslop-godot:end -->';
export const SERVER_NAME = 'unslop-godot';

/** What an agent is told to run, in one list. `command` is how to start the tool, for example `node .agents/skills/unslop-godot/scripts/unslop.mjs`. */
function steps(command, { skillPath }) {
  return [
    `- Before you use a Godot class, method or signal you are not sure of, ask the Godot version of this project: \`${command} lookup <Class.member>\`.`,
    `- After you edit GDScript, scenes, resources or shaders, scan what changed and fix what it lists: \`${command} scan --changed\`. A project that is not in git has no "changed": name the files you edited, with their folders, as \`${command} scan --files scripts/player.gd\`.`,
    `- For a Godot upgrade, compare the current files against both releases before changing them, for example \`${command} upgrade --from 4.7 --to 4.8\`. Separate new findings from existing ones.`,
    `- After a repair, run \`${command} check\` when the project and its configured engine are trusted and Godot is available. Run \`${command} report\` and say which checks ran.`,
    ...(skillPath ? [`- The whole procedure is in \`${skillPath}\`.`] : []),
  ];
}

/** The Cursor rule: read when a Godot file is in play, so it costs nothing in other work. */
export function cursorRule(command, options = {}) {
  return [
    '---',
    'description: Godot code that an AI wrote or changed is checked with unslop-godot before it is called done',
    'globs: "**/*.gd,**/*.tscn,**/*.tres,**/*.gdshader"',
    'alwaysApply: false',
    '---',
    '',
    'This is a Godot project. unslop-godot repairs Godot code that an AI wrote. It does not write new features.',
    '',
    ...steps(command, options),
    '',
  ].join('\n');
}

/** The block for AGENTS.md, which Codex reads. The markers let a later run find it and leave it alone. */
export function agentsBlock(command, options = {}) {
  return [
    BLOCK_START,
    '## Godot code: unslop-godot',
    '',
    'unslop-godot repairs Godot code that an AI wrote. It does not write new features.',
    '',
    ...steps(command, options),
    BLOCK_END,
    '',
  ].join('\n');
}

/**
 * Put `block` into the text of a file that may be there already. The user's text is never changed:
 * the block goes after it, and when a block is there already (even one that was edited) nothing is.
 * @returns {{ text: string, changed: boolean }}
 */
export function mergeBlock(existing, block) {
  if (existing === null) return { text: block, changed: true };
  if (existing.includes(BLOCK_START)) return { text: existing, changed: false };
  const gap = existing.length === 0 ? '' : existing.endsWith('\n\n') ? '' : existing.endsWith('\n') ? '\n' : '\n\n';
  return { text: `${existing}${gap}${block}`, changed: true };
}

/** The entry that starts the server. `script` is the path as that host will read it. */
export const mcpEntry = (script) => ({ command: 'node', args: [script, 'mcp'] });

/**
 * Add the server to the data of an MCP settings file (`.mcp.json`, `.cursor/mcp.json`), beside the servers
 * that are there. A server of the same name is left as it is, even when it differs: it is the user's.
 * @returns {{ data?: object, changed: boolean, problem?: string }}
 */
export function mergeMcpJson(data, entry) {
  const servers = data?.mcpServers;
  if (servers !== undefined && (!servers || typeof servers !== 'object' || Array.isArray(servers))) return { changed: false, problem: 'has an "mcpServers" entry that is not an object' };
  if (servers && Object.hasOwn(servers, SERVER_NAME)) return { data, changed: false };
  return { data: { ...(data ?? {}), mcpServers: { ...(servers ?? {}), [SERVER_NAME]: entry } }, changed: true };
}

const tomlString = (value) => JSON.stringify(String(value));

/** The table for Codex's config.toml. */
export const codexTable = (entry) => `[mcp_servers.${SERVER_NAME}]\ncommand = ${tomlString(entry.command)}\nargs = [${entry.args.map(tomlString).join(', ')}]\n`;

/**
 * Append the table to the text of a Codex config file. A TOML file may end with any table, so a new
 * table after the last line is always valid, and a table of the same name is the user's own.
 * @returns {{ text: string, changed: boolean }}
 */
export function mergeCodexToml(existing, entry) {
  const table = codexTable(entry);
  if (existing === null) return { text: table, changed: true };
  if (new RegExp(`^\\s*\\[mcp_servers\\.(?:${SERVER_NAME}|"${SERVER_NAME}")\\]`, 'm').test(existing)) return { text: existing, changed: false };
  const gap = existing.length === 0 ? '' : existing.endsWith('\n\n') ? '' : existing.endsWith('\n') ? '\n' : '\n\n';
  return { text: `${existing}${gap}${table}`, changed: true };
}
