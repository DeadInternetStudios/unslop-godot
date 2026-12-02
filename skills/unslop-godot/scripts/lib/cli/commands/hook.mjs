// `hook`: what an agent host runs when a session starts and after it edits a file. The host sends
// a JSON object on standard input. Whatever goes wrong here, the hook says nothing and exits 0:
// a hook that breaks the agent's work is worse than no hook.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { answer, baseOf, hostOf, readPayload } from '../../hooks/payload.mjs';
import { postEdit } from '../../hooks/post-edit.mjs';
import { sessionCard } from '../../hooks/session-card.mjs';
import { parseArgs } from '../args.mjs';
import { SPECS } from '../specs.mjs';
import { invocation } from '../context.mjs';
import { io } from '../io.mjs';

const EVENTS = ['session-start', 'post-edit'];

/**
 * With UNSLOP_HOOK_RECORD=<folder> the hook keeps what the host sent, one file per call, so that a
 * real payload can replace the documented ones in tests/fixtures/hooks. The payload holds the text
 * of the file that was written, which is why nothing is recorded unless the variable is set.
 */
function record(event, host, raw) {
  const folder = process.env.UNSLOP_HOOK_RECORD;
  if (!folder || !raw) return;
  try {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, `${Date.now()}-${process.pid}-${host ?? 'host'}-${event}.json`), String(raw).slice(0, 200_000));
  } catch { /* a convenience for maintainers: it must never break the hook */ }
}

export async function hook(argv) {
  const args = parseArgs(argv, SPECS.hook);
  const event = args._[0];
  if (!EVENTS.includes(event)) {
    io.err(`unslop-godot hook: name the event, one of ${EVENTS.join(' or ')}. The agent host runs it and sends JSON on standard input.\n`);
    return 2;
  }
  if (args.opts.host !== undefined && !['claude', 'cursor'].includes(args.opts.host)) {
    io.err(`unslop-godot hook: --host takes claude or cursor, not "${args.opts.host}".\n`);
    return 2;
  }
  try {
    const raw = await io.in();
    record(event, args.opts.host, raw);
    const payload = readPayload(raw);
    const host = hostOf(payload, args.opts.host);
    const command = invocation();
    const context = event === 'session-start' ? sessionCard(baseOf(payload), command) : postEdit(payload, { command, cwd: baseOf(payload) }).context;
    const reply = answer(host, event, context);
    if (reply.out) io.out(reply.out);
    if (reply.err) io.err(reply.err);
    return reply.code;
  } catch (err) {
    if (process.env.UNSLOP_HOOK_DEBUG) io.err(`unslop-godot hook: ${err?.message ?? err}\n`);
    return 0;
  }
}
