// Text that came from a file under scan reaches a terminal, a model and a report. A control
// character in it is no text: `ESC ] 52` writes the clipboard, `ESC [ 2 J` clears the screen, and
// a carriage return writes over the line above, so a scanned script could dress its own finding
// as something else. The characters that reorder text on screen (the "Trojan Source" trick, a
// right-to-left override) are no better. They are shown by name instead: `␛` for escape, `␀` for
// NUL, `<U+202E>` for a bidirectional override.

const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;

function named(ch) {
  const code = ch.charCodeAt(0);
  if (code < 0x20) return String.fromCharCode(0x2400 + code); // the "control pictures" block: ␀ to ␟
  if (code === 0x7f) return '\u2421';
  return `<U+${code.toString(16).toUpperCase().padStart(4, '0')}>`;
}

/** The text with every control character shown by name. Tab and line feed stay. */
export function printable(text) {
  return String(text).replace(HIDDEN, named);
}

const TERMINAL = new RegExp(`(\\u001b\\[[0-9;]*m|\\r\\n)|${HIDDEN.source}`, 'g');

/**
 * What goes to a terminal: the same, except the colours this tool paints itself (`ESC [ ... m`) and a
 * line ending written as CR LF. Anything else a file put in the text is shown by name.
 */
export function forTerminal(text) {
  return String(text).replace(TERMINAL, (match, own) => own ?? named(match));
}
