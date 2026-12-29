// A helper thread: the same module on the shared memory, with its own stack and thread-local storage. Runs its share of
// every parallel step (see parallel_for in threads.js). From tinyasr's web page (GPL-3.0-or-later).
onmessage = ({ data: w }) => {
  const env = {
    memory: w.memory,
    now: () => performance.now() / 1000,
    parallel_for: () => { throw new Error('nested parallel step'); },
  };
  const e = new WebAssembly.Instance(w.mod, { env }).exports;
  e.__stack_pointer.value = w.top;
  e.__wasm_init_tls(w.tls);
  postMessage('up');

  const { ctl, spin } = w, runTask = e.tinyasr_web_task;
  for (let seen = 0;;) {
    for (let k = 0; Atomics.load(ctl, 0) === seen; k++) if (k > spin) Atomics.wait(ctl, 0, seen);
    seen = Atomics.load(ctl, 0);
    const n = ctl[1], task = ctl[4], ctx = ctl[5];
    for (;;) {
      const i = Atomics.add(ctl, 2, 1);
      if (i >= n) break;
      runTask(task, ctx, i);
    }
    Atomics.add(ctl, 3, 1);
    Atomics.notify(ctl, 3);
  }
};
