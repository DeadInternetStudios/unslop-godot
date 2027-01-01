// Turn an ordinary single-threaded Godot 4.8 Web export into one offline file.
// The loader's fetch and worklet paths are scoped to this game. The browser
// needs no local server, extension, external scripts or network connection.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

function replaceOnce(source, pattern, replacement) {
  const at = source.indexOf(pattern);
  if (at < 0 || source.indexOf(pattern, at + pattern.length) !== -1) {
    throw new Error(`Unexpected Godot Web template near ${pattern}`);
  }
  return source.slice(0, at) + replacement + source.slice(at + pattern.length);
}

// This function is serialized into the offline page.
function launch(files, bootstrap) {
  const worklet = (name) => 'data:text/javascript;base64,' + files[name];
  const load = async (name) => {
    if (name !== 'index.wasm' && name !== 'index.pck') throw new Error('Unbundled game asset ' + name);
    if (typeof DecompressionStream === 'undefined') throw new Error('Raincut needs a browser with gzip stream support.');
    const bytes = atob(files[name]);
    const pack = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) pack[i] = bytes.charCodeAt(i);
    const stream = new Blob([pack]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream, {
      headers: { 'Content-Type': name.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' },
    });
  };
  bootstrap(load, worklet);
}

export function offlineGame(folder, notices) {
  const read = (file) => readFileSync(join(folder, file));
  let html = read('index.html').toString('utf8');
  let js = read('index.js').toString('utf8');
  if (!html.includes('const GODOT_THREADS_ENABLED = false;')) throw new Error('Use the single-threaded Web preset.');
  // Godot probes for PWA updates even with PWA export disabled. A file URL has
  // no service worker registration and Chromium rejects that probe.
  js = replaceOnce(js, 'if("serviceWorker"in navigator){', 'if(location.protocol!=="file:"&&"serviceWorker"in navigator){');
  const data = {};
  for (const asset of ['index.wasm', 'index.pck']) {
    data[asset] = gzipSync(read(asset), { level: 9 }).toString('base64');
  }
  for (const extension of ['audio.worklet.js', 'audio.position.worklet.js']) {
    const file = 'index.' + extension;
    data[file] = read(file).toString('base64');
    js = replaceOnce(js, 'return `${loadPath}.' + extension + '`;', `return worklet('${file}');`);
  }
  const embedded = `(${launch})(${JSON.stringify(data)}, function (fetch, worklet) {\n${js}\n});`;
  html = replaceOnce(html, '<script src="index.js"></script>', '<script>' + embedded.replace(/<\/script/gi, '<\\/script') + '</script>');
  for (const file of ['index.png', 'index.icon.png', 'index.apple-touch-icon.png']) {
    html = replaceOnce(html, '"' + file + '"', '"data:image/png;base64,' + read(file).toString('base64') + '"');
  }
  const credits = Buffer.from(notices).toString('base64');
  html = replaceOnce(html, '</style>', `
#status-splash { width: min(60vw, 528px); height: auto; margin: auto; }
#status-progress { accent-color: #ef4636; width: min(42vw, 360px); }
#credits { color: #b8c2d4; position: fixed; right: 6px; bottom: 4px; font: 11px monospace; }
#credits:hover, #credits:focus { color: #fff3d4; }
</style>`);
  return replaceOnce(html, '</body>', `<a id="credits" href="data:text/plain;base64,${credits}" download="Raincut-licenses.txt">Licenses</a>\n</body>`);
}
