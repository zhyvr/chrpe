// The speech models are on TinyASR's own page on Hugging Face. The long number is one version of that page, so they never
// change by themselves. The engine and the three small models that every visit needs are part of this site.
const SPEECH_MODELS = 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/fd84d0d9d53869464859e521b7e783ddae89f056/models';
const VERSION = '39021c5'; // TinyASR's, in the addresses of its files here: browsers keep them for good

// What was downloaded before: the speech models, which Hugging Face doesn't let browsers keep by themselves, and this site's
// engine and small models, so that they are there without internet. (Not there over plain HTTP.)
const store = globalThis.caches?.open('speech-models').catch(() => null);
store?.then(async cache => {
  for (const { url } of await cache?.keys() ?? []) if (!url.startsWith(SPEECH_MODELS) && !url.endsWith(`?v=${VERSION}`)) cache.delete(url); // of another version
});
const urlOf = model => `${SPEECH_MODELS}/${model.file}.gz`;

// WebAssembly threads need a cross-origin isolated page, which the server's headers make this one.
const THREADS = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

async function get(url) {
  const address = `${url}?v=${VERSION}`, cache = await store, kept = await cache?.match(address, { ignoreVary: true });
  if (kept) return kept;
  const res = await fetch(address);
  if (res.ok) {
    cache?.put(address, res.clone()).catch(() => {}); // without room for it, the page needs internet
    return res;
  }
  const plain = res.headers.get('content-type')?.startsWith('text/plain');
  throw new Error(plain ? await res.text() : `${url}: ${res.status} ${res.statusText}`);
}
const getBytes = async url => (await get(url)).arrayBuffer();
const gunzip = blob => new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
const getModel = async name => gunzip(await (await get(`/models/${name}.gz`)).blob());

/** The relaxed-SIMD build where the browser has it (the same results, faster), else the plain one. */
async function getEngine(name) {
  const relaxed = await getBytes(`/engine/${name}-relaxed.wasm`).catch(() => null);
  return relaxed && WebAssembly.validate(relaxed) ? relaxed : getBytes(`/engine/${name}.wasm`);
}

/**
 * The recognizer and the language detector, each in its own worker.
 * on.events({ paragraph, events, reset }), on.progress(0..1), on.error(message),
 * on.stopped(paragraph) after the last events of a recording,
 * on.transcribed({ cancelled }), after cancel() with cancelled: true,
 * on.download({ got, total }) while a model downloads, and on.download(null) once that is over
 */
export function createEngine(on) {
  const loads = new Map(); // file -> { done: a promise, stop() }, in progress or done
  const waiting = new Map(); // file -> { resolve, reject } until the worker has it
  const loaded = new Set();
  const predictions = new Map();
  let recognizer, detector, predictionId = 0;

  async function startRecognizer(build) {
    const [{ wasm, mt }, vad, para] = await Promise.all([
      build,
      getModel('silero_vad.onnx'),
      getModel('tinypar.tpar').catch(() => null), // only splits long text into paragraphs
    ]);
    recognizer = new Worker('/workers/recognizer.js');
    return new Promise((resolve, reject) => {
      const fail = message => {
        reject(new Error(message));
        on.error(message);
      };
      const receive = {
        ready: () => resolve(),
        error: ({ message }) => fail(message),
        events: on.events,
        progress: ({ done }) => on.progress(done),
        transcribed: on.transcribed,
        stopped: ({ paragraph }) => on.stopped(paragraph),
        loaded({ file, error }) {
          const model = waiting.get(file);
          waiting.delete(file);
          if (error) model.reject(new Error(error));
          else model.resolve();
        },
      };
      recognizer.onerror = e => fail(e.message || 'the recognition worker failed');
      recognizer.onmessage = ({ data }) => receive[data.type](data);
      recognizer.postMessage({ type: 'init', wasm, mt, vad, para, threads: THREADS });
    });
  }

  async function startDetector(build) {
    const [{ wasm, mt }, model] = await Promise.all([build, getModel('tinylid.bin')]);
    detector = new Worker('/workers/language.js');
    return new Promise(resolve => {
      const fail = message => { // then it goes on without: nothing may wait for an answer
        console.warn('language detection:', message);
        resolve(null);
        for (const done of predictions.values()) done(null);
        predictions.clear();
      };
      detector.onerror = e => fail(e.message);
      detector.onmessage = ({ data }) => {
        if (data.type === 'ready') resolve(data.langs);
        else if (data.type === 'failed') fail(data.message);
        else {
          predictions.get(data.id)?.(data.probs);
          predictions.delete(data.id);
        }
      };
      detector.postMessage({ type: 'init', wasm, mt, model, threads: THREADS });
    });
  }

  async function download(model, signal) {
    const url = urlOf(model), cache = await store;
    try {
      let packed = await (await cache?.match(url))?.blob();
      if (!packed) {
        packed = await fetchModel(model, url, signal);
        cache?.put(url, new Response(packed)).catch(() => {}); // without room for it, it's downloaded again next time
      }
      const [buf] = await Promise.all([gunzip(packed), ready]);
      await new Promise((resolve, reject) => {
        waiting.set(model.file, { resolve, reject });
        recognizer.postMessage({ type: 'model', file: model.file, buf }, [buf]);
      });
      loaded.add(model.file);
    } catch (err) {
      loads.delete(model.file); // so it can be tried again
      if (signal.aborted) throw err;
      cache?.delete(url);
      on.download(null);
      throw new Error(`Could not load ${url}: ${err.message}`);
    }
  }

  async function fetchModel(model, url, signal) {
    const res = await fetch(url, { signal, referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    const pieces = [], total = model.mb * 1e6;
    let got = 0;
    on.download({ got, total });
    for (const reader = res.body.getReader();;) {
      const { done, value } = await reader.read();
      if (done) break;
      pieces.push(value);
      got += value.length;
      on.download({ got: Math.min(got, total), total });
    }
    on.download(null);
    return new Blob(pieces);
  }

  const build = (async () => {
    const [wasm, mt] = await Promise.all([
      getEngine('tinyasr'),
      THREADS > 1 ? getEngine('tinyasr-mt').catch(() => null) : null,
    ]);
    return { wasm, mt };
  })();
  const ready = startRecognizer(build);
  const languages = startDetector(build).catch(err => console.warn('language detection:', err)); // those it tells apart, in its order

  return {
    /** Resolves once the recognizer runs. What is asked for earlier waits for it. */
    ready,
    isLoaded: model => loaded.has(model.file),
    /** Whether a model was downloaded before, so that loading it takes no time. */
    isKept: async model => loaded.has(model.file) || Boolean(await (await store)?.match(urlOf(model))),
    /** Loads a model unless it's there already: from this browser if it was downloaded before, else from Hugging Face. */
    load(model) {
      if (!loads.has(model.file)) {
        const control = new AbortController();
        loads.set(model.file, { done: download(model, control.signal), stop: () => control.abort() });
      }
      return loads.get(model.file).done;
    },
    /** Gives up downloads that are still going on, except for that of `wanted`. */
    stopLoading(wanted) {
      for (const [file, { stop }] of loads) if (!loaded.has(file) && file !== wanted?.file) stop();
    },

    /** Hears a recording from its start: what there is of it by now, and then what hear() brings, until stop(). */
    listen: (paragraph, model, lang, chunks) => recognizer.postMessage({ type: 'listen', paragraph, file: model.file, lang, chunks }),
    hear: pcm => recognizer.postMessage({ type: 'audio', pcm }),
    stop: () => recognizer?.postMessage({ type: 'stop' }),
    transcribe: (paragraph, model, lang, pcm) => recognizer.postMessage({ type: 'transcribe', paragraph, file: model.file, lang, pcm }),
    cancel: () => recognizer.postMessage({ type: 'cancel' }),

    /** The five likeliest languages of some speech, [{ lang, p }], likeliest first; null if they can't be told. */
    async detect(pcm) {
      const langs = await languages;
      if (!langs) return null;
      const id = ++predictionId;
      const probs = await new Promise(resolve => {
        predictions.set(id, resolve);
        detector.postMessage({ type: 'predict', id, pcm }, [pcm.buffer]);
      });
      return probs && [...probs].map((p, i) => ({ lang: langs[i], p })).sort((a, b) => b.p - a.p).slice(0, 5);
    },
  };
}
