// A small web server for Chrpe. It needs Node.js and nothing else:
//   node server.js         http://localhost:3000
//   node server.js 8080    another port (or PORT=8080 node server.js)
// It only answers this computer, so that nginx or the like can stand in front of it and take care of HTTPS.
// HOST=0.0.0.0 node server.js answers everyone directly.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { pipeline } = require('node:stream');
const { createGzip } = require('node:zlib');

const PORT = Number(process.argv[2] ?? process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '127.0.0.1';

// The website. Nothing else in this folder is ever sent: not this file, not .git, nor anything that is put here later.
const SITE = [
  'index.html', 'languages.json', 'favicon.svg', 'manifest.webmanifest', 'og.png', 'robots.txt', 'sitemap.xml', 'sw.js',
  'css', 'engine', 'icons', 'js', 'models', 'workers',
];

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.png': 'image/png', '.woff2': 'font/woff2', '.gz': 'application/gzip',
};
const COMPRESS = ['.html', '.css', '.js', '.json', '.webmanifest', '.txt', '.xml', '.svg', '.wasm']; // the others already are

// The headers are in the file _headers: an address ("/engine/*"), and under it its headers.
const rules = [];
for (const line of fs.readFileSync(path.join(__dirname, '_headers'), 'utf8').split(/\r?\n/)) {
  if (!line.trim() || line.startsWith('#')) continue;
  if (!/^\s/.test(line)) rules.push({ address: line.trim(), headers: {} });
  else if (!line.trim().startsWith('!')) { // "!" takes a header off on Cloudflare Pages; here a later one replaces it anyway
    const [name, ...value] = line.trim().split(': ');
    rules.at(-1).headers[name] = value.join(': ');
  }
}
function headersFor(address) {
  const fits = rule => (rule.address.endsWith('*') ? address.startsWith(rule.address.slice(0, -1)) : address === rule.address);
  return Object.assign({ 'Cache-Control': 'public, max-age=0, must-revalidate' }, ...rules.filter(fits).map(rule => rule.headers));
}

/** The file at an address. "/ckb" and the like have none: there it's the page, which then shows itself in that language. */
function fileAt(address) {
  const name = path.relative('/', path.join('/', address)), file = path.join(__dirname, name);
  if (SITE.includes(name.split(path.sep)[0]) && fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return file;
  return path.extname(address) ? null : path.join(__dirname, 'index.html');
}

function answer(req, res) {
  let address, file;
  try {
    address = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    file = fileAt(address);
  } catch {
    return res.writeHead(400).end('Bad request');
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
  if (!file) return res.writeHead(404, { ...headersFor(address), 'Content-Type': TYPES['.txt'] }).end('Not found');

  const { size, mtimeMs } = fs.statSync(file), type = path.extname(file), compress = COMPRESS.includes(type);
  const headers = {
    ...headersFor(address),
    'Content-Type': TYPES[type] ?? 'application/octet-stream',
    ETag: `W/"${size}-${Math.round(mtimeMs)}"`,
    ...(compress && { Vary: 'Accept-Encoding' }),
  };
  if (req.headers['if-none-match'] === headers.ETag) return res.writeHead(304, headers).end(); // the browser has it

  const gzip = compress && /\bgzip\b/.test(req.headers['accept-encoding']);
  if (gzip) headers['Content-Encoding'] = 'gzip';
  else headers['Content-Length'] = size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  pipeline([fs.createReadStream(file), ...(gzip ? [createGzip()] : []), res], () => {}); // visitors may leave halfway
}

const server = http.createServer((req, res) => {
  try {
    answer(req, res);
  } catch (err) { // one bad answer doesn't stop the server
    console.error(err);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});
server.on('error', err => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Try another one: node server.js ${PORT + 1}` : err.message);
  process.exit(1);
});
server.listen(PORT, HOST, () => console.log(`Chrpe is running on http://localhost:${PORT}`));
