// Where the commands write. They never touch process.stdout themselves, so a test can capture
// what a command printed without patching the process (which would also catch the test
// runner's own reports).

export const io = {
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
};
