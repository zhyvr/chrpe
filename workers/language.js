// Spoken language detection: tinylid, in its own instance of tinyasr's WebAssembly.
//   { type: 'init', wasm, mt, threads, model } -> { type: 'ready', langs }, or { type: 'failed', message }
//   { type: 'predict', id, pcm } (16 kHz mono) -> { type: 'probs', id, probs }
// From tinyasr's web page (github.com/dkaraush/tinyasr, GPL-3.0-or-later).
importScripts('threads.js');

let x, h, n;

async function init(m) {
  x = await instantiate(m);
  const b = new Uint8Array(m.model), p = x.tinylid_alloc(b.length);
  mem().set(b, p);
  h = x.tinylid_load(p, b.length);
  x.tinylid_dealloc(p, b.length);
  if (H) x.tinylid_set_parallel_for(h, x.tinyasr_web_parallel_for(), 0, H + 1);
  n = x.tinylid_num_languages(h);
  postMessage({ type: 'ready', langs: Array.from({ length: n }, (_, i) => str(x.tinylid_language(h, i))) });
}

onmessage = ({ data: m }) => {
  if (m.type === 'init') init(m).catch(err => postMessage({ type: 'failed', message: err.message }));
  else if (m.type === 'predict') {
    const a = x.tinylid_alloc(m.pcm.length * 4), o = x.tinylid_alloc(n * 4);
    new Float32Array(MEM.buffer, a, m.pcm.length).set(m.pcm);
    const predict = H ? x.tinylid_predict_parallel : x.tinylid_predict;
    const failed = predict(h, a, m.pcm.length, 16000, 0, o);
    const probs = new Float32Array(MEM.buffer, o, n).slice();
    x.tinylid_dealloc(a, m.pcm.length * 4);
    x.tinylid_dealloc(o, n * 4);
    postMessage({ type: 'probs', id: m.id, probs: failed ? null : probs });
  }
};
