import { concat, decode, loudness, outline, RATE, speechOnly, wav } from './audio.js';
import { createDisplayMenu } from './display.js';
import { createEngine } from './engine.js';
import { CHECKS, codeFor, likeliest, PLAUSIBLE, remembered, rememberHeard, rememberVariant, startingLanguage, verdict } from './language.js';
import { modelFor } from './languages.js';
import { recall, remember } from './memory.js';
import { closeMicrophone, openMicrophone } from './microphone.js';
import { clock, languageName, percent, Problem, showIn, t } from './page.js';
import * as panel from './panels.js';
import { createPicker } from './picker.js';
import { createPlayer } from './player.js';
import { createTranscript } from './transcript.js';
import { createWave } from './wave.js';

const $ = id => document.getElementById(id);
const site = document.body.dataset.site;
const { setButton, setStatus } = panel;

const wave = createWave($('wave'));
const player = createPlayer($('player'), $('film'), {
  onTime(seconds, loud) {
    transcript.highlight(playing, seconds);
    wave.push(loud);
  },
});
const transcript = createTranscript($('transcript'), {
  onPlay(paragraph, seconds) {
    toPlayer(paragraph);
    player.playFrom(seconds);
  },
  onChange: () => showActions(),
});
const picker = createPicker($('picker'), {
  onChange(choice) {
    used = true;
    remember('choice', choice ?? '');
    if (choice) rememberVariant(choice);
    if (recording) return hearIn(recording, choice);
    onlyLoad(choice);
    showActions();
    if (choice) loadChoice();
    else sayReady();
  },
});
const engine = createEngine({
  events: transcript.apply,
  progress: done => panel.setProgress(done, () => percent(done)),
  stopped(id) {
    transcript.finish(id);
    const { last } = transcript;
    if (isFree() && last?.id === id) sayDone(last);
  },
  transcribed({ cancelled }) {
    const { last } = transcript;
    if (last && !cancelled) last.done = true;
    rest();
    if (!last) setStatus(() => t('ready')); // it was cleared
    else if (cancelled) setStatus(() => t('stopped'));
    else sayDone(last);
  },
  error(message) {
    if (!started) return; // engine.ready says so
    if (recording) stopRecording();
    job = null;
    rest();
    setStatus(() => `${t('error')}: ${message}`, true);
  },
  download(state) {
    if (state) panel.setProgress(state.got / state.total, () => panel.progressOf(state), () => t('downloading'));
    else panel.setProgress(null);
  },
});

// 'loading' (the engine: what is asked for in the meantime waits for it), 'idle', 'starting' (a recording: the microphone is
// opened), 'recording', 'preparing' (a file, or a recording that couldn't be recognized while it went on: it is decoded, its
// language detected, its model downloaded), 'transcribing' (it), 'failed' (the engine)
let mode = 'loading';
let started = false; // whether the engine is there
let used = false; // whether the visitor has done anything yet
let recording = null; // the one going on
let job = null; // what is being prepared or transcribed: once this is another one, or none, that isn't wanted any more
let playing = null; // the paragraph in the player

const isFree = () => mode === 'idle' || mode === 'loading';

function setMode(next) {
  const focused = document.activeElement;
  mode = next;
  panel.setMode(next);
  if (next === 'idle' || next === 'recording') panel.setProgress(null);
  const isBusy = next === 'preparing' || next === 'transcribing';
  $('record').disabled = next === 'failed';
  $('file').disabled = !isFree();
  picker.disabled = isBusy || next === 'failed'; // a recording can go on in another language
  wave.pause(isBusy);
  showActions();
  keepScreenOn(!isFree() && next !== 'failed');
  if (focused === $('file') || focused === $('again')) $('record').focus(); // they can't keep it, and this one stops what they began
}

/** Nothing is going on any more. */
const rest = () => setMode(started ? 'idle' : 'loading');

/** Whether the clear button brings back what it has cleared. */
const isUndo = () => !recording && !transcript.last && transcript.canRestore;

/** What can be done with the text and with the last audio. */
function showActions() {
  const { last, hasText } = transcript, { choice } = picker, undo = isUndo();
  const inOther = choice ? choice !== last?.lang : !last?.auto; // than the language picked now
  $('again').hidden = !isFree() || !last?.audio || (last.done && !inOther);
  $('copy').hidden = $('save-text').hidden = !hasText;
  $('clear').hidden = !hasText && !last?.audio && !undo;
  setButton($('clear'), undo ? 'undo' : 'clear', undo ? 'undo' : 'clear');
}

// When a phone's screen goes dark, its browser stops everything, recordings too.
let screenLock = null;
function keepScreenOn(yes) {
  if (yes) return screenLock ??= navigator.wakeLock?.request('screen').catch(() => null);
  screenLock?.then(lock => lock?.release());
  screenLock = null;
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !screenLock) return;
  screenLock = null; // it ended when the page was hidden
  keepScreenOn(true);
});

/** The newest words are at the bottom of the text: where the window ends above it, the recorder comes to the top. */
function reveal() {
  if ($('transcript').getBoundingClientRect().bottom > window.innerHeight) $('recorder').scrollIntoView();
}

/** What the next recording starts with. */
const upcoming = () => picker.choice ?? startingLanguage();

/** Resolves to whether the model for that is here already. */
async function sayReady() {
  const isHere = await engine.isKept(modelFor(upcoming()));
  if (isFree()) setStatus(() => t(isHere ? 'ready' : 'firstUse'));
  return isHere;
}
const sayDone = ({ words, lang }) => setStatus(() => (words.length ? t('done', { language: languageName(lang) }) : t('noWords')));

/** One model at a time: gives up downloading those for other languages, or, without one, any. */
function onlyLoad(lang) {
  engine.stopLoading(modelFor(lang));
  panel.setProgress(null); // if it's this one that is on its way, its next piece says so again
}

async function loadModel(lang) {
  await engine.load(modelFor(lang)).catch(err => {
    if (err.name === 'AbortError') throw err; // it isn't wanted any more
    console.warn(err);
    throw new Problem('cannotLoad');
  });
}
/** The same, ahead of its use: if it fails, it's tried again then. */
const loadUpcoming = () => loadModel(upcoming()).catch(() => {});

/** The model of a picked language comes at once, so that the words of a recording can start right away. */
async function loadChoice() {
  const { choice } = picker, isStill = () => isFree() && choice === picker.choice;
  if (!engine.isLoaded(modelFor(choice))) setStatus(() => t('loading'));
  try {
    await loadModel(choice);
    if (isStill()) setStatus(() => t('ready'));
  } catch (err) {
    if (isStill() && err.say) setStatus(err.say, true);
  }
}

/** The language picked before the page was left or refreshed. (It was once kept with the name of its model before it.) */
function savedChoice() {
  const lang = recall('choice')?.split(' ').at(-1);
  return modelFor(lang) ? lang : null;
}

const detected = lang => () => t('detected', { language: languageName(lang) });
const probably = lang => () => t('notSure', { language: languageName(lang) });
const noModel = lang => () => t('noModel', { language: languageName(lang) });

// ---- recording ----

async function startRecording() {
  if (!navigator.mediaDevices) return setStatus(() => t('needsHttps'), true); // or localhost
  const rec = {
    auto: false, lang: null, // what it's to be recognized in: see hearIn()
    heard: null, // and what it is recognized in by now, once the model for that is there
    found: null, // () => text: what the checks have said about its language
    problem: null, // () => text: why it isn't recognized
    paragraph: null, chunks: [], samples: 0,
    raw: true, silent: 0, // samples since the microphone was opened, if all were (nearly) zero
    step: 0, checkAt: 0, checking: false, confirmed: false, // language checks: see CHECKS
    over: false,
  };
  used = true;
  player.pause();
  setMode('starting');
  loadUpcoming(); // while the browser asks for the microphone
  try {
    rec.microphone = await openMicrophone(true, pcm => hear(rec, pcm));
  } catch (err) {
    onlyLoad(picker.choice);
    rest();
    setStatus(microphoneProblem(err), true);
    return;
  }
  player.hide();
  rec.paragraph = transcript.newParagraph();
  recording = rec;
  setMode('recording');
  reveal();
  $('time').textContent = clock(0);
  hearIn(rec, picker.choice);
}

/** Has a recording recognized in the language picked, from its start or later on; null: in the one that is detected. */
function hearIn(rec, choice) {
  Object.assign(rec, { auto: !choice, found: null, step: 0, checkAt: 0, confirmed: false });
  if (rec.auto) picker.showFound(null);
  recognize(rec, choice ?? startingLanguage());
}

const microphoneProblem = err => () => (err.name === 'NotAllowedError' ? t('blocked') : `${t('noMicrophone')}: ${err.message}`);

function hear(rec, pcm) {
  if (rec.over) return;
  if (rec.silent !== null) checkSound(rec, pcm);
  rec.chunks.push(pcm);
  rec.samples += pcm.length;
  if (rec.heard) engine.hear(pcm);
  const loud = loudness(pcm);
  wave.push(loud);
  panel.setLevel(loud);
  $('time').textContent = clock(rec.samples / RATE);
  if (rec.auto) checkLanguage(rec);
}

/**
 * Has a recording recognized in a language. Nobody waits for its model: once that is there, the recognizer hears the recording
 * from its start. Until then it goes on in the language it had, if any.
 */
async function recognize(rec, lang) {
  Object.assign(rec, { lang, problem: null });
  onlyLoad(lang);
  tellAbout(rec);
  try {
    await loadModel(lang);
  } catch (err) {
    if (rec.over || rec.lang !== lang) return;
    rec.lang = rec.heard ?? lang;
    rec.problem = err.say ?? (() => err.message);
    return tellAbout(rec);
  }
  if (rec.over || rec.lang !== lang || rec.heard === lang) return; // stopRecording() sees to it, or it's another one by now, or this one already
  rec.heard = lang;
  engine.listen(rec.paragraph.id, modelFor(lang), lang, rec.chunks);
  tellAbout(rec);
}

function tellAbout(rec) {
  if (rec === recording) setStatus(rec.problem ?? rec.found ?? (() => t(rec.auto ? 'detecting' : 'listening')), Boolean(rec.problem));
}

// 2 s of (nearly) zeros from the raw microphone: some setups only deliver sound with the browser's own processing, so
// it is reopened that way and the recording goes on. Still zeros: say which input it is.
async function checkSound(rec, pcm) {
  if (pcm.some(v => Math.abs(v) >= 0.001)) {
    rec.silent = null;
    return;
  }
  rec.silent += pcm.length;
  if (rec.silent < 2 * RATE || rec !== recording) return;
  if (!rec.raw) {
    rec.silent = null;
    const [track] = rec.microphone.stream.getAudioTracks();
    setStatus(() => (track?.label ? `${t('silent')} (${track.label})` : t('silent')), true);
    return;
  }
  rec.raw = false;
  rec.silent = 0;
  closeMicrophone(rec.microphone);
  try {
    rec.microphone = await openMicrophone(false, next => hear(rec, next));
    if (rec.over) closeMicrophone(rec.microphone);
  } catch (err) {
    setStatus(microphoneProblem(err), true);
  }
}

// One check at a time. A sure answer that isn't the current language switches to it: its model is downloaded if needed,
// and hears the recording so far.
async function checkLanguage(rec) {
  if (rec.checking || rec.step >= CHECKS.length) return;
  const [seconds, needed] = CHECKS[rec.step];
  if (rec.samples < Math.max(seconds * RATE, rec.checkAt)) return;
  rec.checkAt = rec.samples * 1.1; // looking for speech goes through the whole recording: not for every piece of it
  rec.checking = true;
  const result = await verdict(engine.detect, concat(rec.chunks), seconds, needed);
  rec.checking = false;
  if (!rec.auto) return; // one was picked in the meantime
  if (result !== undefined) rec.step++; // that much speech was heard: the next check waits for more
  if (!result?.sure || rec.over) return; // the next one hears more; at the end the likeliest may do
  const lang = codeFor(result.lang), isNew = lang !== rec.lang;
  if (!lang) {
    rec.found = noModel(result.lang);
    return tellAbout(rec);
  }
  if (isNew && rec.confirmed && result.p < 0.8) return; // a confirmed language only moves for a clearly surer answer
  rec.confirmed = true;
  rec.found = detected(lang);
  rememberHeard(result.lang);
  picker.showFound(lang);
  if (isNew) recognize(rec, lang);
  else tellAbout(rec);
}

function stopRecording() {
  const rec = recording, { paragraph, auto, lang, heard } = rec;
  recording = null;
  rec.over = true;
  closeMicrophone(rec.microphone);
  engine.stop();
  panel.setLevel(0);
  rest();
  setStatus(() => t(heard ? 'transcribing' : 'stopped')); // its last words are still to come: see on.stopped
  if (!rec.samples) return;
  const pcm = concat(rec.chunks), isDone = heard === lang;
  Object.assign(paragraph, { auto, lang, done: isDone, awaited: Boolean(heard) });
  addAudio(paragraph, pcm);
  if (auto) picker.showFound(lang);
  const isSure = !auto || rec.confirmed;
  if (!isDone && speechOnly(pcm).length) transcribe(paragraph, pcm, isSure ? rec : null); // its model hasn't come yet
  else if (!isDone) setStatus(() => t('noWords'));
  else if (!isSure) checkOnceMore(rec, pcm);
}

/** At the end, if no check has confirmed the language: once more, on all the speech there is. */
async function checkOnceMore(rec, pcm) {
  const seconds = speechOnly(pcm).length / RATE;
  if (seconds < 0.5 || seconds > 30) return; // a long one was checked while it went on
  const result = await verdict(engine.detect, pcm, seconds, 0.6);
  if (!result || !isFree() || picker.choice || transcript.last !== rec.paragraph) return; // something newer has started, or the text was cleared
  const { sure } = result, best = sure ? result : likeliest(result), lang = best && codeFor(best.lang);
  if (!lang || (!sure && best.p < PLAUSIBLE)) return;
  if (sure) rememberHeard(best.lang);
  if (lang !== rec.lang) transcribe(rec.paragraph, pcm, { auto: true, lang, found: (sure ? detected : probably)(lang) });
}

// ---- files, and recordings to be heard once more ----

/** Makes a paragraph playable: from `source` (a file), or else the samples themselves. */
function addAudio(paragraph, pcm, source = wav(pcm)) {
  transcript.setAudio(paragraph, {
    source,
    url: URL.createObjectURL(source),
    seconds: pcm.length / RATE,
    outline: outline(pcm),
    video: source.type.startsWith('video'),
  });
  toPlayer(paragraph);
  showActions();
}

function toPlayer(paragraph) {
  playing = paragraph;
  player.load(paragraph.audio);
  $('save').hidden = Boolean(paragraph.title); // the visitor has that file already
}

/** Transcribes a file into a paragraph of its own, or the audio of a paragraph again. */
async function transcribeFile(source, paragraph = null) {
  if (recording) stopRecording();
  if (!isFree()) return;
  const mine = job = {}, name = source.name && `\u2068${source.name}\u2069`; // it may run in the other direction than the page
  const say = text => [name, text].filter(Boolean);
  used = true;
  player.pause();
  setMode('preparing');
  setStatus(() => say(t('loading')).join(' · '));
  reveal();
  const pcm = await decode(source).catch(() => null);
  if (job !== mine) return;
  if (!pcm) {
    rest();
    setStatus(() => say(t('cannotRead')).join(': '), true);
    return;
  }
  if (!paragraph) addAudio(paragraph = transcript.newParagraph(source.name), pcm, source);
  reveal(); // a video has made the page longer
  transcribe(paragraph, pcm);
}

/**
 * Transcribes audio that is all there. known: { lang }, and if that was detected { auto: true, found: () => text }; if nothing
 * is known, the language is detected.
 */
async function transcribe(paragraph, pcm, known = picker.choice && { lang: picker.choice }) {
  const mine = job = {};
  setMode('preparing');
  if (!known) setStatus(() => t('detecting'));
  try {
    const { auto = false, lang, found } = known ?? await detectLanguage(pcm);
    if (job !== mine) return;
    if (auto) picker.showFound(lang);
    setStatus(found ?? (() => t('loading')));
    onlyLoad(lang);
    await loadModel(lang);
    if (job !== mine) return;
    Object.assign(paragraph, { auto, lang, done: false, from: 0 });
    setMode('transcribing');
    setStatus(() => t('transcribing'));
    engine.transcribe(paragraph.id, modelFor(lang), lang, pcm); // on.transcribed comes when it's done
  } catch (err) {
    if (job !== mine) return;
    rest();
    setStatus(err.say ?? (() => err.message), true);
  }
}

/** Ends what is going on, if that isn't a recording. The text that is there by then stays. */
function cancel() {
  const wasTranscribing = mode === 'transcribing';
  job = null;
  onlyLoad(null);
  if (wasTranscribing) return engine.cancel(); // on.transcribed comes
  rest();
  setStatus(() => t('stopped'));
}

/** The language of audio that is all there: from all the speech the detector can take, else from shorter pieces of it. */
async function detectLanguage(pcm) {
  const speech = speechOnly(pcm).length / RATE;
  let first = null, sure = null;
  picker.showFound(null);
  for (const [seconds, needed] of [[Math.min(30, speech), 0.6], ...CHECKS.toReversed()]) {
    if (seconds < 0.5) continue;
    const result = await verdict(engine.detect, pcm, seconds, needed);
    first ||= result;
    if (result?.sure) {
      sure = result;
      break;
    }
  }
  const use = (lang, found) => ({ auto: true, lang, found: found(lang) });
  if (sure && modelFor(sure.lang)) {
    rememberHeard(sure.lang);
    return use(codeFor(sure.lang), detected);
  }
  const best = first && !first.sure && likeliest(first);
  if (best && (best.p >= PLAUSIBLE || !remembered())) return use(codeFor(best.lang), probably);
  return use(startingLanguage(), sure ? () => noModel(sure.lang) : probably);
}

// ---- controls ----

$('record').addEventListener('click', () => {
  if (recording) stopRecording();
  else if (isFree()) startRecording();
  else if (mode !== 'starting') cancel();
});

$('again').addEventListener('click', () => transcribeFile(transcript.last.audio.source, transcript.last));

let taken = ''; // the text as it was last copied or saved
let copiedTimer;
$('copy').addEventListener('click', async () => {
  const { text } = transcript;
  try {
    await navigator.clipboard.writeText(text);
  } catch { // a page without HTTPS has no clipboard, only the command that copies what is selected
    getSelection().selectAllChildren($('transcript'));
    if (!document.execCommand('copy')) return; // it stays selected, for the visitor to copy
    getSelection().removeAllRanges();
  }
  taken = text;
  setButton($('copy'), 'copied', 'check');
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => setButton($('copy'), 'copy', 'copy'), 2000);
});

function download(url, name) {
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
}
const dated = () => `${site}-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}`;

$('save-text').addEventListener('click', () => {
  const { text, title } = transcript, url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  download(url, `${title.replace(/\.\w+$/, '') || dated()}.txt`);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  taken = text;
});

$('save').addEventListener('click', () => download(playing.audio.url, `${dated()}.wav`));

$('clear').addEventListener('click', () => {
  if (isUndo()) {
    transcript.restore();
    if (transcript.last.audio) toPlayer(transcript.last);
  } else {
    if (mode === 'preparing' || mode === 'transcribing') cancel();
    const next = transcript.clear(recording?.paragraph, recording ? recording.samples / RATE : 0);
    player.hide();
    if (recording) recording.paragraph = next;
  }
  if (isFree()) setStatus(() => t('ready'));
});

// The text is only here. Before it's gone with the page, the browser asks.
window.addEventListener('beforeunload', event => {
  const { text } = transcript;
  if (recording || (text && text !== taken)) event.preventDefault();
});

$('file').addEventListener('change', ({ target }) => {
  if (target.files[0]) transcribeFile(target.files[0]);
  target.value = ''; // so the same file can be picked again
});

let over = 0; // dragenter and dragleave also fire for every element in between
const canDrop = () => isFree() || Boolean(recording?.heard); // a recording that still waits for its model comes first
document.addEventListener('dragenter', ({ dataTransfer }) => {
  if (!dataTransfer?.types.includes('Files')) return;
  over++;
  $('drop').hidden = !canDrop();
});
document.addEventListener('dragleave', () => { // a cancelled drag doesn't say what it held
  if (over && --over === 0) $('drop').hidden = true;
});
document.addEventListener('dragover', event => {
  event.preventDefault();
  event.dataTransfer.dropEffect = canDrop() ? 'copy' : 'none';
});
document.addEventListener('drop', event => {
  event.preventDefault();
  over = 0;
  $('drop').hidden = true;
  if (event.dataTransfer.files[0] && canDrop()) transcribeFile(event.dataTransfer.files[0]);
});

document.documentElement.addEventListener('themechange', () => {
  wave.recolor();
  player.draw();
});

createDisplayMenu($('display'));
setStatus(() => t('loading'));
picker.restore(savedChoice());
showIn(document.documentElement.lang); // as first.js found out
setMode('loading');

engine.ready.then(async () => {
  started = true;
  if (mode === 'loading') rest();
  if (used) return;
  if (await sayReady() && mode === 'idle') loadUpcoming(); // so that the words of a recording can start right away
}, err => {
  if (recording) stopRecording();
  job = null;
  setMode('failed');
  setStatus(() => `${t('error')}: ${err.message}`, true);
});

navigator.serviceWorker?.register('/sw.js').catch(err => console.warn('offline use:', err)); // so that it opens without internet
