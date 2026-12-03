// Where the commands write, and where `hook` reads. They never touch process.stdout themselves, so
// a test can capture what a command printed without patching the process (which would also catch
// the test runner's own reports).

import { forTerminal } from '../util/printable.mjs';

/**
 * Everything on standard input, or '' when there is none (a terminal) or it stays open longer than
 * `waitMs`. A hook has five seconds. `explain -` waits for the end of a log that a running game may still
 * be writing, so it passes Infinity.
 */
function readStdin(waitMs = 5000) {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) {
      resolve('');
      return;
    }
    let data = '';
    const finish = () => {
      clearTimeout(timer);
      process.stdin.pause(); // a host that keeps the pipe open must not keep this process alive
      resolve(data);
    };
    const timer = Number.isFinite(waitMs) ? setTimeout(finish, waitMs) : null;
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => { data += chunk; });
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
  });
}

// On a terminal, a control character that came out of a scanned file (a file name, a line of the code, a diff) would be obeyed: see util/printable.mjs.
// Into a pipe the bytes stay as they are, so a diff still applies and a file name stays a file name.
const shown = (stream, text) => (stream.isTTY ? forTerminal(text) : text);

export const io = {
  out: (text) => process.stdout.write(shown(process.stdout, text)),
  err: (text) => process.stderr.write(shown(process.stderr, text)),
  in: (waitMs) => readStdin(waitMs),
};
