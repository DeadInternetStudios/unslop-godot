// Reading what Godot printed.
//
// Text from a terminal, from `user://logs/godot.log` or from the editor's panels all holds the same
// things in different dress: a message, then where it happened. The engine's own format is
//
//   SCRIPT ERROR: Invalid call. Nonexistent function 'foo' in base 'Nil'.
//             at: f (res://player.gd:5)
//             GDScript backtrace (most recent call first):
//                 [0] f (res://player.gd:5)
//
//   ERROR: Node not found: "Label" (relative to "/root/Main").
//      at: get_node (scene/main/node.cpp:1976)
//      GDScript backtrace (most recent call first):
//          [0] _ready (res://player.gd:4)
//
// A script error names the script in its `at:` line. An engine error names a line of the engine's C++
// there, and the script's line is the first frame of the backtrace. The editor prints the same messages
// as `E 0:00:01:0123   player.gd:23 @ _process(): message` in the debugger, and as
// `res://player.gd:23 - Parse Error: message` in the output panel. The readers below take all of these,
// and a bare message with no prefix at all, because that is what people paste.

const ANSI = /\x1b\[[0-9;]*m/g;

/** Godot 4.2 colours its messages even into a pipe. */
export const stripAnsi = (text) => text.replace(ANSI, '');

const START = [
  { re: /^\s*(?:USER )?(SCRIPT ERROR|SCRIPT WARNING|ERROR|WARNING): (.*)$/, take: (m) => ({ kind: m[1].toLowerCase().replace(' ', '-'), message: m[2].trim() }) },
  { re: /^\s*([EW]) \d+:\d{2}:\d{2}:\d{3,4}\s+(.*)$/, take: (m) => editorLine(m[1], m[2]) },
  { re: /^\s*(res:\/\/\S+?\.(?:gd|tscn|tres|gdshader)):(\d+)(?::\d+)? - (?:(?:Parse )?Error|Warning): (.*)$/, take: (m) => ({ kind: 'script-error', message: m[3].trim(), at: { func: null, file: m[1], line: Number(m[2]) } }) },
];

/** The debugger's own line: `player.gd:23 @ _process(): message`, or just the message. */
function editorLine(letter, rest) {
  const m = /^(\S+?\.(?:gd|tscn|tres|gdshader)):(\d+) @ ([^(\s]+)\(\): (.*)$/.exec(rest);
  const kind = letter === 'E' ? 'error' : 'warning';
  if (m) return { kind, message: m[4].trim(), at: { func: m[3], file: m[1], line: Number(m[2]) } };
  return { kind, message: rest.trim() };
}

const AT = /^\s+at: (.+?) \((\S+?):(\d+)\)\s*$/;
const FRAME = /^\s*\[(\d+)\] (.+?) \((\S+?):(\d+)\)\s*$/;
const BACKTRACE = /^\s*GDScript backtrace \(most recent call first\):\s*$/;
const EDITOR_CHILD = /^\s*<(GDScript Error|C\+\+ Error|GDScript Source|C\+\+ Source|Stack Trace)>\s*(.*)$/;
const EDITOR_PLACE = /(\S+?\.(?:gd|tscn|tres|gdshader)):(\d+)(?: @ ([^(\s]+)\(\))?/;

/** Is this a file of the game, not of the engine? */
const isGameFile = (file) => /^res:\/\//.test(file) || /\.(?:gd|tscn|tres|gdshader)$/.test(file);

function finish(entry) {
  const game = entry.frames.find((f) => isGameFile(f.file)) ?? (entry.at && isGameFile(entry.at.file) ? entry.at : null);
  entry.where = game ? { file: game.file, line: game.line, function: game.func && !game.func.includes('::') ? game.func : null } : null;
  return entry;
}

/**
 * Split text into the messages it holds.
 * @returns {{ kind: string, message: string, at: object|null, frames: object[], where: object|null, line: number, raw: string[] }[]}
 *   `kind` is script-error, script-warning, error, warning or text (a line with no prefix).
 *   `where` is the first place in the game's own files that the entry names.
 */
export function parseLog(input) {
  const lines = stripAnsi(String(input ?? '')).replace(/\r\n?/g, '\n').split('\n');
  const entries = [];
  let cur = null;
  const close = () => {
    if (cur) entries.push(finish(cur));
    cur = null;
  };
  lines.forEach((raw, i) => {
    if (!raw.trim()) {
      close();
      return;
    }
    for (const s of START) {
      const m = s.re.exec(raw);
      if (!m) continue;
      close();
      const got = s.take(m);
      cur = { kind: got.kind, message: got.message, at: got.at ?? null, frames: [], where: null, line: i + 1, raw: [raw] };
      return;
    }
    if (cur) {
      let m = AT.exec(raw);
      if (m) {
        const place = { func: m[1], file: m[2], line: Number(m[3]) };
        if (cur.at) cur.frames.push(place); // a second place, after the engine's own: the game's line may be this one
        else cur.at = place;
        cur.raw.push(raw);
        return;
      }
      if (BACKTRACE.test(raw)) {
        cur.raw.push(raw);
        return;
      }
      m = FRAME.exec(raw);
      if (m) {
        cur.frames.push({ func: m[2], file: m[3], line: Number(m[4]) });
        cur.raw.push(raw);
        return;
      }
      m = EDITOR_CHILD.exec(raw);
      if (m) {
        const place = /Source|Stack/.test(m[1]) ? EDITOR_PLACE.exec(m[2]) : null;
        if (place) cur.frames.push({ func: place[3] ?? null, file: place[1], line: Number(place[2]) });
        if (/GDScript Error/.test(m[1]) && cur.message.length < m[2].length) cur.message = m[2].trim();
        cur.raw.push(raw);
        return;
      }
    }
    // Not a continuation: a bare message, or something that is not Godot's at all.
    close();
    cur = { kind: 'text', message: raw.trim(), at: null, frames: [], where: null, line: i + 1, raw: [raw] };
  });
  close();
  return entries;
}
