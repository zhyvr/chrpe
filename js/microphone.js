/**
 * Opens the microphone and hands 40 ms pieces of 16 kHz audio to onChunk.
 * raw: without the browser's echo cancellation, noise suppression and gain control (the models learned from raw audio).
 */
export async function openMicrophone(raw, onChunk) {
  const audio = raw ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : true;
  const stream = await navigator.mediaDevices.getUserMedia({ audio });
  const ctx = new AudioContext();
  await ctx.audioWorklet.addModule('/workers/mic-processor.js');
  const node = new AudioWorkletNode(ctx, 'mic');
  node.port.onmessage = ({ data }) => onChunk(data);
  ctx.createMediaStreamSource(stream).connect(node);
  if (ctx.state === 'suspended') await ctx.resume();
  return { stream, ctx };
}

export function closeMicrophone({ stream, ctx }) {
  stream.getTracks().forEach(track => track.stop());
  if (ctx.state !== 'closed') ctx.close();
}
