// Where the commands write, and where `hook` reads. They never touch process.stdout themselves, so
// a test can capture what a command printed without patching the process (which would also catch
// the test runner's own reports).

/** Everything on standard input, or '' when there is none (a terminal) or it stays open too long. */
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
    const timer = setTimeout(finish, waitMs);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => { data += chunk; });
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
  });
}

export const io = {
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
  in: () => readStdin(),
};
