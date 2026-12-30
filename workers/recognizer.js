// Recognition: one tinyasr_models per downloaded model, one session per recording. The session logic (streaming pass,
// re-decodes, voice activity, end of turn) is all in the library; this moves bytes and JSON.
// From tinyasr's web page (github.com/dkaraush/tinyasr, GPL-3.0-or-later).
importScripts('threads.js');

const BEAM = 1; // beam width of the full-context pass: greedy (the library's own default, 4, is ~20% slower here)
const models = {}; // file -> tinyasr_models pointer
let x = null, vad = null, para = null;
let S = 0, M = 0; // the live session and its model
let paragraph = 0; // the page's id for the text being recognized: it goes back with every event
let cancelled = false; // the file being transcribed isn't wanted any more

function put(b) {
  const p = x.tinyasr_alloc(b.length);
  mem().set(b, p);
  return [p, b.length];
}
const cstr = s => put(new TextEncoder().encode(s + '\0'));
const free = ([p, n]) => x.tinyasr_dealloc(p, n);

function withPcm(a, f) {
  const p = x.tinyasr_alloc(a.length * 4);
  new Float32Array(MEM.buffer, p, a.length).set(a);
  try {
    return f(p);
  } finally {
    x.tinyasr_dealloc(p, a.length * 4);
  }
}

function load(file, buf) {
  if (models[file]) return;
  const a = put(new Uint8Array(buf)), v = put(vad), err = x.tinyasr_alloc(256);
  mem()[err] = 0;
  const m = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 256);
  free(a);
  free(v);
  const e = str(err);
  x.tinyasr_dealloc(err, 256);
  if (!m) throw new Error(e || `could not load ${file}`);
  if (para) {
    const pb = put(para), pe = x.tinyasr_alloc(256);
    x.tinyasr_set_para(m, pb[0], pb[1], pe, 256);
    free(pb);
    x.tinyasr_dealloc(pe, 256);
  }
  if (H) x.tinyasr_set_parallel_for(m, x.tinyasr_web_parallel_for(), 0, H + 1);
  models[file] = m;
}

// A session or file takes exactly one language; without one the library returns NULL and says why.
function create(make, lang) {
  const l = cstr(lang || ''), err = x.tinyasr_alloc(512);
  mem()[err] = 0;
  const p = make(l[0], err, 512), e = str(err);
  free(l);
  x.tinyasr_dealloc(err, 512);
  if (!p) throw new Error(e || 'could not start recognition');
  return p;
}
const newSession = lang => create((l, err, n) => x.tinyasr_session_new(M, l, x.tinyasr_clock(), BEAM, 0, err, n), lang);
const hear = pcm => JSON.parse(str(withPcm(pcm, p => x.tinyasr_session_push(S, p, pcm.length))));
const tell = (events, reset = false) => (events.length || reset) && postMessage({ type: 'events', paragraph, events, reset });

function stop() {
  if (!S) return;
  tell(JSON.parse(str(x.tinyasr_session_finish(S))));
  x.tinyasr_session_free(S);
  S = 0;
  postMessage({ type: 'stopped', paragraph });
}

async function transcribe(m) {
  cancelled = false;
  const seconds = m.pcm.length / 16000;
  const f = create((l, err, n) => x.tinyasr_file_new(models[m.file], l, BEAM, err, n), m.lang);
  const drain = () => {
    for (let r; (r = x.tinyasr_file_next(f));) {
      tell([{ type: 'commit', words: JSON.parse(str(r)) }]);
      postMessage({ type: 'progress', done: seconds > 0 ? Math.min(1, x.tinyasr_file_position(f) / seconds) : 1 });
    }
  };
  try {
    for (let at = 0; at < m.pcm.length && !cancelled; at += 80000) {
      const piece = m.pcm.subarray(at, at + 80000);
      withPcm(piece, p => x.tinyasr_file_push(f, p, piece.length));
      drain();
      await new Promise(done => setTimeout(done)); // lets a cancel in
    }
    if (cancelled) return postMessage({ type: 'transcribed', cancelled });
    x.tinyasr_file_finish(f);
    drain();
    postMessage({ type: 'transcribed', cancelled });
  } finally {
    x.tinyasr_file_free(f);
  }
}

const handlers = {
  async init(m) {
    vad = new Uint8Array(m.vad);
    para = m.para ? new Uint8Array(m.para) : null;
    x = await instantiate(m);
    postMessage({ type: 'ready' });
  },
  model(m) {
    try {
      load(m.file, m.buf);
      postMessage({ type: 'loaded', file: m.file });
    } catch (err) {
      postMessage({ type: 'loaded', file: m.file, error: err.message });
    }
  },
  // A recording: what there is of it by now, a second at a time, so that its words don't all come at the end. If it's being heard
  // already, in another language than auto-detect has found, that session goes without a word.
  listen(m) {
    if (S) x.tinyasr_session_free(S);
    S = 0;
    ({ paragraph } = m);
    M = models[m.file];
    S = newSession(m.lang);
    for (let at = 0; at === 0 || at < m.chunks.length; at += 25) tell(m.chunks.slice(at, at + 25).flatMap(hear), at === 0);
  },
  audio(m) {
    if (S) tell(hear(m.pcm));
  },
  stop,
  transcribe(m) {
    stop();
    ({ paragraph } = m);
    tell([], true); // a recording may have words already, from when it went on
    return transcribe(m);
  },
  cancel() {
    cancelled = true;
  },
};

onmessage = async ({ data }) => {
  try {
    await handlers[data.type](data);
  } catch (err) {
    console.error(err);
    postMessage({ type: 'error', message: err.message || String(err) });
  }
};
