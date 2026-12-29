// Audio as the models take it: mono Float32Array at 16 kHz.

export const RATE = 16000;

export function concat(chunks) {
  const all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  return all;
}

/** Any audio or video file the browser can decode. */
export async function decode(file) {
  const ctx = new AudioContext();
  try {
    const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
    const mono = new OfflineAudioContext(1, Math.ceil(decoded.duration * RATE), RATE);
    const source = mono.createBufferSource();
    source.buffer = decoded;
    source.connect(mono.destination);
    source.start();
    return (await mono.startRendering()).getChannelData(0).slice();
  } finally {
    ctx.close();
  }
}

const energy = (pcm, from, to) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += pcm[i] * pcm[i];
  return 10 * Math.log10(sum / Math.max(1, to - from) + 1e-12); // dBFS
};

/** How loud, from 0 (a quiet room) to 1 (speaking up). */
export const loudness = (pcm, from = 0, to = pcm.length) => Math.max(0, Math.min(1, (energy(pcm, from, to) + 52) / 38));

/** The loudness of `n` equal pieces: a recording's outline. */
export const outline = (pcm, n = 480) =>
  Float32Array.from({ length: n }, (_, i) => loudness(pcm, Math.floor(i / n * pcm.length), Math.floor((i + 1) / n * pcm.length)));

/**
 * Only the speech: 30 ms frames louder than the recording's own noise floor (+12 dB, at least -55 dBFS), and 200 ms
 * around them. Pauses and room noise never reach the language detector.
 */
export function speechOnly(pcm) {
  const hop = 480, frames = Math.floor(pcm.length / hop);
  if (!frames) return pcm.subarray(0, 0);
  const db = Float32Array.from({ length: frames }, (_, f) => energy(pcm, f * hop, (f + 1) * hop));
  const floor = db.slice().sort()[Math.floor(frames * 0.1)];
  const threshold = Math.max(floor + 12, -55), pad = Math.round(0.2 / 0.03);
  const keep = new Uint8Array(frames);
  for (let f = 0; f < frames; f++) {
    if (db[f] > threshold) keep.fill(1, Math.max(0, f - pad), Math.min(frames, f + pad + 1));
  }
  const out = new Float32Array(keep.reduce((n, k) => n + k, 0) * hop);
  let at = 0;
  for (let f = 0; f < frames; f++) {
    if (!keep[f]) continue;
    out.set(pcm.subarray(f * hop, (f + 1) * hop), at);
    at += hop;
  }
  return out;
}

/** A 16-bit WAV: the exact audio the model heard. */
export function wav(pcm) {
  const view = new DataView(new ArrayBuffer(44 + 2 * pcm.length));
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + 2 * pcm.length, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, 2 * pcm.length, true);
  for (let i = 0; i < pcm.length; i++) view.setInt16(44 + 2 * i, Math.max(-1, Math.min(1, pcm[i])) * 32767, true);
  return new Blob([view], { type: 'audio/wav' });
}
