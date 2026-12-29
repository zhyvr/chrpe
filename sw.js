// Lets the page open without internet: the browser runs this between the page and the network, and it keeps a copy of the
// page's files. With internet everything comes from the network as usual, so a new version shows at once.
// The engine and the models are kept by js/engine.js.

// Everything the page is made of. A new file in js/ or workers/ has to be added here.
const PAGE = [
  '/', '/languages.json', '/css/style.css', '/favicon.svg', '/manifest.webmanifest', '/icons/icon-180.png', '/icons/icon-192.png',
  ...['audio', 'display', 'engine', 'first', 'install', 'language', 'languages', 'main', 'memory', 'menu', 'microphone', 'page',
    'panels', 'picker', 'player', 'theme', 'transcript', 'wave'].map(name => `/js/${name}.js`),
  ...['helper', 'language', 'mic-processor', 'recognizer', 'threads'].map(name => `/workers/${name}.js`),
];
const FONTS = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];
const PATIENCE = 5000; // ms for the network to answer: with a bad connection it may never do

let offline = false; // when the page last opened. Its files then come from the copy, too: never a mix of two versions

/** A new copy: all the files, or if one can't be had, none. */
const keep = async () => (await caches.open('page')).addAll(PAGE);
const kept = async what => (await caches.open('page')).match(what, { ignoreVary: true });

async function open(event) {
  const network = fetch(event.request);
  try {
    const page = await Promise.race([network, new Promise((_, giveUp) => setTimeout(giveUp, PATIENCE))]);
    offline = false;
    if (page.ok) event.waitUntil(keep().catch(() => {})); // else the copy from before stays
    return page;
  } catch {
    offline = true;
    return await kept('/') ?? network; // "/ckb" and the like are the same page
  }
}

async function file(request) {
  const saved = offline && await kept(request);
  if (saved) return saved;
  try {
    return await fetch(request);
  } catch (err) {
    const copy = await kept(request);
    if (copy) return copy;
    throw err;
  }
}

/** Fonts never change at their address: once here, they aren't fetched again. Without them the device's own font shows. */
async function font(url) {
  const cache = await caches.open('fonts'), saved = await cache.match(url, { ignoreVary: true });
  if (saved) return saved;
  const res = await fetch(url, offline ? { cache: 'force-cache', signal: AbortSignal.timeout(1000) } : {}); // the page waits for it
  if (res.ok) cache.put(url, res.clone()).catch(() => {});
  return res;
}

addEventListener('install', event => {
  skipWaiting();
  event.waitUntil(keep());
});
addEventListener('fetch', event => {
  const { request } = event, { origin } = new URL(request.url);
  if (request.method !== 'GET') return;
  if (FONTS.includes(origin)) event.respondWith(font(request.url));
  else if (origin !== location.origin) return; // the speech models
  else event.respondWith(request.mode === 'navigate' ? open(event) : file(request));
});
