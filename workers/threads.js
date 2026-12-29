// Starts tinyasr's WebAssembly, on several threads where the page is allowed to. Loaded by recognizer.js and
// language.js: each has its own memory and helpers, so recognition and language detection can run at the same time.
// From tinyasr's web page (github.com/dkaraush/tinyasr, GPL-3.0-or-later).

let MEM, H = 0, ctl, runTask; // memory, helpers, and what they share: step, n, next task, helpers done, task, ctx

const mem = () => new Uint8Array(MEM.buffer);

function str(p) {
  if (!p) return null;
  const m = mem();
  let e = p;
  while (m[e]) e++;
  return new TextDecoder().decode(m.slice(p, e));
}

const SPIN = 2000; // checks before sleeping (the next step usually comes within microseconds)

function parallel_for(n, task, ctx) {
  ctl[1] = n;
  ctl[4] = task;
  ctl[5] = ctx;
  Atomics.store(ctl, 2, 0);
  Atomics.store(ctl, 3, 0);
  Atomics.add(ctl, 0, 1);
  Atomics.notify(ctl, 0);
  for (;;) {
    const i = Atomics.add(ctl, 2, 1);
    if (i >= n) break;
    runTask(task, ctx, i);
  }
  // Every helper reports once per step (all of them started before the first), so ctx isn't used after this returns.
  for (let k = 0, done; (done = Atomics.load(ctl, 3)) < H; k++) if (k > SPIN) Atomics.wait(ctl, 3, done, 1);
}

async function startThreaded({ mt, threads }, now) {
  const helpers = [];
  let timeout;
  try {
    MEM = new WebAssembly.Memory({ initial: 1024, maximum: 16384, shared: true });
    ctl = new Int32Array(new SharedArrayBuffer(64));
    const mod = new WebAssembly.Module(mt);
    const ex = new WebAssembly.Instance(mod, { env: { memory: MEM, now, parallel_for } }).exports;
    runTask = ex.tinyasr_web_task;
    if (!runTask) throw new Error('not a threaded build');
    const STACK = 1 << 20;
    await new Promise((resolve, reject) => {
      let up = 0;
      timeout = setTimeout(() => reject(new Error('helper startup timed out')), 10000);
      for (let k = 1; k < threads; k++) {
        const w = new Worker('helper.js');
        helpers.push(w);
        w.onerror = w.onmessageerror = e => { e.preventDefault(); reject(new Error(e.message || 'helper failed')); };
        w.onmessage = () => { if (++up === threads - 1) resolve(); };
        const top = ex.tinyasr_alloc(STACK) + STACK, tls = ex.tinyasr_alloc(ex.__tls_size.value);
        w.postMessage({ mod, memory: MEM, ctl, top, tls, spin: SPIN });
      }
    });
    H = helpers.length;
    for (const w of helpers) w.onerror = w.onmessageerror = w.onmessage = null;
    return ex;
  } catch (err) {
    helpers.forEach(w => w.terminate());
    runTask = null;
    console.warn('tinyasr: using one thread', err);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/** { wasm, mt, threads } -> the module's exports. mt, the build with threads, is null where they can't be used. */
async function instantiate(m) {
  const now = () => performance.now() / 1000;
  const threaded = m.mt && m.threads > 1 && await startThreaded(m, now);
  if (threaded) return threaded;
  const ex = new WebAssembly.Instance(new WebAssembly.Module(m.wasm), { env: { now } }).exports;
  MEM = ex.memory;
  return ex;
}
