// The microphone at the device's own rate, resampled to 16 kHz (linear interpolation over a 3-tap average) and posted in
// 40 ms pieces. A 16 kHz AudioContext on a 48 kHz input gives silence on some setups, hence this.
// From tinyasr's web page (github.com/dkaraush/tinyasr, GPL-3.0-or-later).
registerProcessor('mic', class extends AudioWorkletProcessor {
  ratio = sampleRate / 16000;
  at = 0; // where the next output sample falls in this block; negative: between the last one and this
  lastRaw = 0;
  last = 0;
  out = [];

  process(inputs) {
    const raw = inputs[0][0];
    if (!raw) return true;
    const n = raw.length, smooth = new Float32Array(n);
    for (let j = 0; j < n; j++) {
      const before = j > 0 ? raw[j - 1] : this.lastRaw, after = j + 1 < n ? raw[j + 1] : raw[j];
      smooth[j] = this.ratio >= 2 ? (before + raw[j] + after) / 3 : raw[j];
    }
    let t = this.at;
    while (t < n - 1) {
      const k = Math.floor(t), a = k < 0 ? this.last : smooth[k];
      this.out.push(a + (smooth[k + 1] - a) * (t - k));
      t += this.ratio;
    }
    this.at = t - n;
    this.lastRaw = raw[n - 1];
    this.last = smooth[n - 1];
    if (this.out.length >= 640) {
      const piece = Float32Array.from(this.out);
      this.out = [];
      this.port.postMessage(piece, [piece.buffer]);
    }
    return true;
  }
});
