// A page that holds what a command printed, so `100x shots` can take a picture of the real output.
// The text comes from a saved capture of the command, never from a hand: this file only dresses it.

const CLASS_OF = { 1: 'bold', 2: 'dim', 31: 'red', 32: 'green', 33: 'yellow', 36: 'cyan' };

const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Terminal colour codes (`ESC[31m`) as spans, and the text around them escaped. Nothing of the codes is left. */
export function ansiToHtml(text) {
  const active = new Set();
  let out = '';
  let last = 0;
  const put = (chunk) => {
    if (!chunk) return;
    out += active.size ? `<span class="${[...active].join(' ')}">${escapeHtml(chunk)}</span>` : escapeHtml(chunk);
  };
  for (const m of text.matchAll(/\u001b\[([\d;]*)m/g)) {
    put(text.slice(last, m.index));
    last = m.index + m[0].length;
    for (const code of m[1].split(';').map(Number)) {
      if (code === 0 || Number.isNaN(code)) active.clear();
      else if (CLASS_OF[code]) active.add(CLASS_OF[code]);
    }
  }
  put(text.slice(last));
  return out.replace(/\u001b\[[\d;]*[A-Za-z]/g, '');
}

/**
 * The first `head` lines and the last `tail` lines of a long output, with one line between that says how many
 * were left out. Short output is returned whole.
 */
export function cutMiddle(text, { head = 40, tail = 6 } = {}) {
  const lines = text.replace(/\n+$/, '').split('\n');
  if (lines.length <= head + tail + 2) return { text: lines.join('\n'), shown: lines.length, total: lines.length };
  const left = lines.length - head - tail;
  return { text: [...lines.slice(0, head), `\u001b[2m… ${left} more lines …\u001b[0m`, ...lines.slice(-tail)].join('\n'), shown: head + tail, total: lines.length };
}

const STYLE = `
:root { color-scheme: dark; }
* { box-sizing: border-box; }
body { margin: 0; padding: 24px; background: #0d1117; color: #d7dde4; font: 14px/1.55 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
main { max-width: 1180px; margin: 0 auto; border: 1px solid #2b323b; border-radius: 10px; background: #12171e; overflow: hidden; }
.bar { display: flex; gap: 8px; align-items: center; padding: 10px 14px; border-bottom: 1px solid #2b323b; background: #171d25; color: #9aa4b0; font-size: 12px; }
.bar i { width: 10px; height: 10px; border-radius: 50%; background: #3a424d; display: inline-block; }
.cmd { margin: 0; padding: 14px 18px 0; font-size: 14px; font-weight: 700; color: #f2f5f8; }
.cmd .prompt { color: #7ee787; }
pre { margin: 0; padding: 10px 18px 18px; overflow-x: auto; tab-size: 4; }
pre.wrap { white-space: pre-wrap; overflow-wrap: anywhere; }
.bold { font-weight: 700; color: #f2f5f8; }
.dim { color: #8b96a3; }
.red { color: #ff8a80; }
.green { color: #7ee787; }
.yellow { color: #e8b84a; }
.cyan { color: #79c0ff; }
`;

/** The whole page for one command and what it printed. `wrap` lets a long line break at the edge, the way a terminal does. */
export function renderPage(text, { command, head = 40, tail = 6, wrap = false } = {}) {
  const cut = cutMiddle(text, { head, tail });
  const title = command ? `$ ${command}` : 'output';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<div class="bar" aria-hidden="true"><i></i><i></i><i></i></div>
${command ? `<p class="cmd"><span class="prompt">$</span> ${escapeHtml(command)}</p>\n` : ''}<pre${wrap ? ' class="wrap"' : ''}>${ansiToHtml(cut.text)}</pre>
</main>
</body>
</html>
`;
}
