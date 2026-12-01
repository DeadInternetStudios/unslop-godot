// The Model Context Protocol over standard input and output: JSON-RPC 2.0, one message per line.
// Only what a server of tools needs: initialize, ping, tools/list and tools/call. No dependency,
// and nothing is ever written to the output except protocol messages.

export const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

export const ERRORS = {
  parse: -32700,
  request: -32600,
  method: -32601,
  params: -32602,
  internal: -32603,
};

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

const failure = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const success = (id, result) => ({ jsonrpc: '2.0', id, result });

/**
 * A server for a set of tools.
 * @param info          { name, title, version }
 * @param instructions  what the model should know about the server as a whole
 * @param tools         [{ name, title, description, inputSchema, annotations, run(args) -> { text, structured?, isError? } }]
 */
export function createServer({ info, instructions, tools }) {
  const byName = new Map(tools.map((t) => [t.name, t]));

  const listing = () => tools.map((t) => ({
    name: t.name,
    title: t.title,
    description: t.description,
    inputSchema: t.inputSchema,
    ...(t.annotations ? { annotations: t.annotations } : {}),
  }));

  async function call(params) {
    if (!isObject(params) || typeof params.name !== 'string') return { error: [ERRORS.params, 'tools/call needs a tool name'] };
    const tool = byName.get(params.name);
    if (!tool) return { error: [ERRORS.params, `unknown tool "${params.name}". The tools are ${tools.map((t) => t.name).join(', ')}`] };
    const args = params.arguments ?? {};
    if (!isObject(args)) return { error: [ERRORS.params, 'arguments must be an object'] };
    try {
      const out = await tool.run(args);
      const result = { content: [{ type: 'text', text: String(out.text ?? '') }], isError: !!out.isError };
      if (isObject(out.structured)) result.structuredContent = out.structured;
      return { result };
    } catch (err) {
      // A tool that fails is reported to the model as a result it can read, not as a broken protocol.
      return { result: { content: [{ type: 'text', text: `${tool.name} failed: ${err?.message ?? err}` }], isError: true } };
    }
  }

  /** One request or notification. Returns the response object, or null for a notification. */
  async function handle(message) {
    if (!isObject(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      return failure(isObject(message) ? message.id : null, ERRORS.request, 'not a JSON-RPC 2.0 request');
    }
    const { id, method, params } = message;
    const isNotification = id === undefined;
    const reply = (value) => (isNotification ? null : value);
    switch (method) {
      case 'initialize': {
        const asked = isObject(params) ? params.protocolVersion : null;
        const protocolVersion = PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0];
        return reply(success(id, { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: info, instructions }));
      }
      case 'ping':
        return reply(success(id, {}));
      case 'tools/list':
        return reply(success(id, { tools: listing() }));
      case 'tools/call': {
        const done = await call(params);
        if (isNotification) return null;
        return done.error ? failure(id, ...done.error) : success(id, done.result);
      }
      default:
        // notifications/initialized, notifications/cancelled and the like need no answer
        if (method.startsWith('notifications/') || isNotification) return null;
        return failure(id, ERRORS.method, `${method} is not supported`);
    }
  }

  /** One line of input: the answer to write (a string), or null. Batches are answered as a batch. */
  async function line(text) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      return JSON.stringify(failure(null, ERRORS.parse, 'the line is not JSON'));
    }
    if (Array.isArray(parsed)) {
      if (!parsed.length) return JSON.stringify(failure(null, ERRORS.request, 'an empty batch'));
      const answers = [];
      for (const item of parsed) {
        const r = await handle(item);
        if (r) answers.push(r);
      }
      return answers.length ? JSON.stringify(answers) : null;
    }
    const r = await handle(parsed);
    return r ? JSON.stringify(r) : null;
  }

  return { handle, line, listing };
}

/**
 * Read lines from `input` and write the answers to `output` until the input ends. Requests are
 * answered one at a time, in order: a tool may start an engine, and two engines never run at once.
 */
export async function serve(server, input, output) {
  input.setEncoding?.('utf8');
  let buffer = '';
  let chain = Promise.resolve();
  const answer = (text) => {
    chain = chain.then(async () => {
      const out = await server.line(text);
      if (out) output.write(`${out}\n`);
    }).catch((err) => {
      // one broken request must not end the session
      output.write(`${JSON.stringify(failure(null, ERRORS.internal, String(err?.message ?? err)))}\n`);
    });
  };
  await new Promise((resolve, reject) => {
    input.on('data', (chunk) => {
      buffer += chunk;
      let at;
      while ((at = buffer.indexOf('\n')) >= 0) {
        const text = buffer.slice(0, at).trim();
        buffer = buffer.slice(at + 1);
        if (text) answer(text);
      }
    });
    input.on('end', () => {
      if (buffer.trim()) answer(buffer.trim());
      resolve();
    });
    input.on('error', reject);
  });
  await chain;
}
