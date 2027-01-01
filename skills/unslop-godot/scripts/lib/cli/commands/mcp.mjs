// `mcp`: the same commands as a Model Context Protocol server on standard input and output, for
// agents that take tools through MCP. Only protocol messages go to standard output.

import { createServer, serve } from '../../mcp/rpc.mjs';
import { buildTools } from '../../mcp/tools.mjs';
import { parseArgs } from '../args.mjs';
import { SPECS } from '../specs.mjs';
import { invocation, packageVersion } from '../context.mjs';
import { io } from '../io.mjs';

export const INSTRUCTIONS = [
  'unslop-godot repairs Godot code that an AI wrote. It does not write features.',
  'On a trusted project, use unslop_version to check the target and installed engines. On unfamiliar projects start with unslop_scan or static unslop_upgrade. Discovery runs executables, including godot_path in .unslop.toml.',
  'Before you write a Godot class, method, property or annotation you are not sure of, ask unslop_lookup. Never invent a name.',
  'For migration questions use unslop_upgrade with to set to the destination release. If the project already moved, also give from. Only request engine loads for trusted projects.',
  'After you edit .gd, .tscn, .tres or .gdshader files, run unslop_scan with the files you changed, and unslop_fix to see the safe fixes (nothing is written until apply is true).',
  'unslop_check and unslop_probe start a real Godot on a copy of the project; they need a Godot binary, which unslop_version reports.',
  'Use unslop_playtest to inspect visible controls and text or check a flow with ordered steps. Run it only on an existing, trusted project with a trusted Godot executable. Pair a click with an assertion about its outcome.',
  'When the game or the editor prints an error or a warning you do not understand, pass the text to unslop_explain as message: it says what the text means, what usually causes it and what to change.',
  'Say which check ran when you report: engine-verified, statically-verified or unverified.',
].join(' ');

export function serverFor(tools = buildTools()) {
  return createServer({
    info: { name: 'unslop-godot', title: 'unslop-godot', version: packageVersion() },
    instructions: INSTRUCTIONS,
    tools,
  });
}

export async function mcp(argv, { input = process.stdin, output = process.stdout, tools } = {}) {
  const args = parseArgs(argv, SPECS.mcp);
  const server = serverFor(tools);
  if (args.opts.list) {
    io.out(`${server.listing().map((t) => `${t.name}  ${t.title}`).join('\n')}\n`);
    return 0;
  }
  if (input === process.stdin && process.stdin.isTTY) {
    io.err(`unslop-godot mcp speaks the Model Context Protocol on standard input and output. Add it to an agent's MCP settings as the command: ${invocation()} mcp\n`);
  }
  // Anything that prints by mistake must not land in the protocol stream.
  const saved = io.out;
  io.out = (text) => process.stderr.write(text);
  try {
    await serve(server, input, output);
  } finally {
    io.out = saved;
  }
  return 0;
}
