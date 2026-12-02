// The page that a picture of the real output is taken from: colours become spans, nothing is lost or
// invented, and a long output is cut in the middle with a line that says so.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROOT } from './helpers.mjs';

const { ansiToHtml, cutMiddle, renderPage } = await import(`${ROOT}/tools/lib/demo-page.mjs`);

const ESC = '\u001b';

test('colour codes become spans, a reset ends them, and no code is left in the page', () => {
  const html = ansiToHtml(`a ${ESC}[1m${ESC}[31mbold red${ESC}[0m b ${ESC}[2mdim${ESC}[0m`);
  assert.equal(html, 'a <span class="bold red">bold red</span> b <span class="dim">dim</span>');
  assert.doesNotMatch(ansiToHtml(`${ESC}[7mx${ESC}[0m ${ESC}[2Ky`), /\u001b/, 'a code it does not style is dropped, not printed');
});

test('what the command printed cannot become markup', () => {
  const html = renderPage('<script>alert(1)</script> & </pre>\n', { command: 'run <x> && y' });
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; &lt;\/pre&gt;/);
  assert.match(html, /run &lt;x&gt; &amp;&amp; y/);
});

test('a long output keeps its first and last lines and says how many it left out', () => {
  const lines = Array.from({ length: 100 }, (_, i) => `line ${i + 1}`);
  const cut = cutMiddle(lines.join('\n'), { head: 10, tail: 3 });
  assert.equal(cut.total, 100);
  assert.equal(cut.shown, 13);
  const shown = cut.text.split('\n');
  assert.equal(shown[0], 'line 1');
  assert.equal(shown[9], 'line 10');
  assert.match(shown[10], /… 87 more lines …/);
  assert.deepEqual(shown.slice(-3), ['line 98', 'line 99', 'line 100']);
  assert.equal(cutMiddle('one\ntwo\n', { head: 10, tail: 3 }).text, 'one\ntwo', 'a short output is shown whole');
});

test('the page is one document with the command above the output, and wrap is a choice', () => {
  const html = renderPage('hello\n', { command: 'unslop-godot scan demo' });
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<meta name="viewport"/);
  assert.match(html, /<p class="cmd"><span class="prompt">\$<\/span> unslop-godot scan demo<\/p>\s*<pre>hello<\/pre>/);
  assert.match(renderPage('x', { wrap: true }), /<pre class="wrap">/);
});
