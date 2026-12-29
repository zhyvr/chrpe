import { concat, decode, loudness, outline, RATE, speechOnly, wav } from './audio.js';
import { createDisplayMenu } from './display.js';
import { createEngine } from './engine.js';
import { CHECKS, codeFor, likeliest, PLAUSIBLE, remembered, rememberHeard, rememberVariant, startingLanguage, verdict } from './language.js';
import { modelFor, MODELS } from './languages.js';
import { recall, remember } from './memory.js';
import { closeMicrophone, openMicrophone } from './microphone.js';
import { clock, languageName, number, onLanguage, percent, Problem, showIn, t } from './page.js';
import * as panel from './panels.js';
import { createPicker } from './picker.js';
import { createPlayer } from './player.js';
import { createTranscript } from './transcript.js';
import { createWave } from './wave.js';

const $ = id => document.getElementById(id);
const site = document.body.dataset.site;
const { named, setStatus } = panel;

const wave = createWave($('wave'));
const player = createPlayer($('player'), $('film'), {
  onTime(seconds, loud) {
    transcript.highlight(playing, seconds);
    wave.push(loud);
  },
});
const transcript = createTranscript($('transcript'), {
  onPlay(paragraph, seconds) {
    playing = paragraph;
    player.load(paragraph.audio);
    player.playFrom(seconds);
  },
});
const picker = createPicker($('picker'), {
  onChange(choice) {
    remember('choice', choice ? `${choice.model.file} ${choice.lang}` : '');
    if (choice) rememberVariant(choice.lang);
    panel.showChoice(choice);
    engine.stopLoading(); // of what was picked before
    panel.setProgress(null);
    showUpcomingModel();
    if (choice) loadChoice();
    else setStatus(() => t('firstUse'));
  },
});
const engine = createEngine({
  events: transcript.apply,
  progress(done) {
    panel.setProgress(done, () => percent(done));
    if (file) wave.push(file.outline[Math.min(file.outline.length - 1, Math.floor(done * file.outline.length))]);
  },
  transcribed({ lang, speed, cancelled }) {
    setMode('idle');
    const words = !cancelled && transcript.last.words.length;
    setStatus(() => (cancelled ? t('ready') : words ? t('done', { language: languageName(lang), speed: number(speed, 1) }) : t('noWords')));
  },
  error(message) {
    if (mode === 'loading') return; // engine.ready says so
    if (mode === 'recording') stopRecording();
    setMode('idle');
    setStatus(() => `${t('error')}: ${message}`);
  },
  model(model, state) {
    if (state.total) panel.setProgress(state.got / state.total, () => panel.progressOf(state));
    else panel.setProgress(null);
    panel.showModel(model, state);
  },
});

// 'idle', 'starting' (a recording: its model is downloaded), 'recording', 'preparing' (a file: it is decoded, its
// language detected, its model downloaded), 'transcribing' (it)
let mode = 'loading';
let recording = null; // the one going on
let lastRecording = null; // for Save audio
let file = null; // the audio of the file being transcribed
let playing = null; // the paragraph in the player

function setMode(next) {
  mode = next;
  panel.setMode(next);
  if (next === 'idle' || next === 'recording') panel.setProgress(null);
  $('record').disabled = next !== 'idle' && next !== 'recording';
  $('clear').disabled = false;
  $('file').disabled = picker.disabled = next !== 'idle';
}

/** The model the next recording starts with. */
const upcomingModel = () => picker.choice?.model ?? modelFor(startingLanguage());
async function showUpcomingModel() {
  const model = upcomingModel();
  panel.showModel(model, engine.isLoaded(model) ? 'loaded' : 'missing');
  if (await engine.isKept(model) && mode === 'idle' && model === upcomingModel()) panel.showModel(model, 'loaded');
}

async function loadModel(model) {
  await engine.load(model).catch(err => {
    if (err.name === 'AbortError') throw err; // another one was picked
    console.warn(err);
    throw new Problem('cannotLoad');
  });
  panel.showModel(model, 'loaded');
}

/** The model of a picked language comes at once, so that a recording can start right away. */
async function loadChoice() {
  const { model } = picker.choice, isStill = () => mode === 'idle' && model === picker.choice?.model;
  if (!engine.isLoaded(model)) setStatus(() => t('downloading'));
  try {
    await loadModel(model);
    if (isStill()) setStatus(() => t('ready'));
  } catch (err) {
    if (isStill() && err.say) setStatus(err.say);
  }
}

/** The language picked before the page was left or refreshed. Its model is only loaded now if it was downloaded then. */
function savedChoice() {
  const [file, lang] = (recall('choice') ?? '').split(' ');
  const model = MODELS.find(model => model.file === file && model.languages.includes(lang));
  return model ? { model, lang } : null;
}

async function check(pcm, seconds, needed) {
  const result = await verdict(engine.detect, pcm, seconds, needed);
  if (result) panel.showVerdict(result);
  return result;
}

// ---- recording ----

async function startRecording() {
  if (!navigator.mediaDevices) return setStatus(() => t('needsHttps')); // or localhost
  const auto = !picker.choice;
  const lang = auto ? startingLanguage() : picker.choice.lang, model = auto ? modelFor(lang) : picker.choice.model;
  player.hide();
  $('save').hidden = true;
  setMode('starting');
  try {
    if (!engine.isLoaded(model)) setStatus(() => t('downloading'));
    await loadModel(model);
  } catch (err) {
    setMode('idle');
    setStatus(err.say ?? (() => err.message));
    return;
  }

  const rec = {
    auto, lang, model,
    paragraph: transcript.newParagraph(),
    chunks: [], samples: 0,
    raw: true, silent: 0, // samples since the microphone was opened, if all were (nearly) zero
    step: 0, checkAt: 0, checking: false, confirmed: false, // language checks: see CHECKS
    over: false,
  };
  try {
    rec.microphone = await openMicrophone(true, pcm => hear(rec, pcm));
  } catch (err) {
    setMode('idle');
    setStatus(() => `${t('noMicrophone')}: ${err.message}`);
    return;
  }
  engine.start(rec.paragraph.id, model, codeFor(model, lang));
  recording = lastRecording = rec;
  setMode('recording');
  $('time').textContent = clock(0);
  if (auto) panel.showGuess(codeFor(model, lang));
  setStatus(() => t(auto ? 'detecting' : 'listening'));
}

function hear(rec, pcm) {
  if (rec.over) return;
  if (rec.silent !== null) checkSound(rec, pcm);
  rec.chunks.push(pcm);
  rec.samples += pcm.length;
  engine.hear(pcm);
  const loud = loudness(pcm);
  wave.push(loud);
  panel.setLevel(loud);
  $('time').textContent = clock(rec.samples / RATE);
  if (rec.auto) checkLanguage(rec);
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
    setStatus(() => (track?.label ? `${t('silent')} (${track.label})` : t('silent')));
    return;
  }
  rec.raw = false;
  rec.silent = 0;
  closeMicrophone(rec.microphone);
  try {
    rec.microphone = await openMicrophone(false, next => hear(rec, next));
    if (rec.over) closeMicrophone(rec.microphone);
  } catch (err) {
    setStatus(() => `${t('noMicrophone')}: ${err.message}`);
  }
}

/** Whether a recording is already being recognized in a detected language. */
const isIn = (rec, lang) => codeFor(modelFor(lang), lang) === codeFor(rec.model, rec.lang);

// One check at a time. A sure answer that isn't the current language switches to it: its model is downloaded if needed,
// and hears the recording so far.
async function checkLanguage(rec) {
  if (rec.checking || rec.step >= CHECKS.length) return;
  const [seconds, needed] = CHECKS[rec.step];
  if (rec.samples < Math.max(seconds * RATE, rec.checkAt)) return;
  rec.checkAt = rec.samples * 1.1; // looking for speech goes through the whole recording: not for every piece of it
  rec.checking = true;
  const result = await check(concat(rec.chunks), seconds, needed);
  rec.checking = false;
  if (result !== undefined) rec.step++; // that much speech was heard: the next check waits for more
  if (!result?.sure) return; // the next one hears more; at the end the likeliest may do
  const { lang, p } = result, live = rec === recording;
  if (!modelFor(lang)) {
    if (live) setStatus(() => t('noModel', { language: named(lang, p) }));
  } else if (isIn(rec, lang)) {
    rec.confirmed = true;
    rememberHeard(lang);
    panel.showLanguage(codeFor(rec.model, lang), p, true);
    if (live) setStatus(() => t('detected', { language: named(lang, p) }));
  } else if (!rec.confirmed || p >= 0.8) { // a confirmed language only moves for a clearly surer answer
    rec.confirmed = true;
    rememberHeard(lang);
    switchLanguage(rec, result);
  }
}

/** At the end, unless a check has confirmed the language: once more, on all the speech there is. */
async function checkOnceMore(rec) {
  if (rec.confirmed || !rec.samples) return;
  const pcm = concat(rec.chunks), seconds = speechOnly(pcm).length / RATE;
  if (seconds < 0.5 || seconds > 30) return; // a long one was checked while it went on
  const result = await check(pcm, seconds, 0.6);
  if (!result) return;
  if (result.sure) {
    if (!modelFor(result.lang)) return;
    rememberHeard(result.lang);
    if (!isIn(rec, result.lang)) switchLanguage(rec, result);
    else panel.showLanguage(codeFor(rec.model, rec.lang), result.p, true);
    return;
  }
  const best = likeliest(result);
  if (best && best.p >= PLAUSIBLE && !isIn(rec, best.lang)) switchLanguage(rec, best, false);
}

async function switchLanguage(rec, { lang, p }, sure = true) {
  const model = modelFor(lang), found = () => t(sure ? 'detected' : 'notSure', { language: named(lang, p) });
  if (!engine.isLoaded(model)) setStatus(() => `${found()} · ${t('downloading')}`);
  try {
    await loadModel(model);
  } catch (err) {
    if (transcript.last === rec.paragraph && err.say) setStatus(err.say); // it goes on in the language it had
    return;
  }
  if (transcript.last !== rec.paragraph) return; // something newer has started, or the text was cleared
  rec.lang = lang;
  rec.model = model;
  engine.replay(rec.paragraph.id, model, codeFor(model, lang), rec.chunks, rec.over);
  panel.showLanguage(codeFor(model, lang), p, sure);
  setStatus(found);
}

function stopRecording() {
  const rec = recording;
  recording = null;
  rec.over = true;
  closeMicrophone(rec.microphone);
  if (rec.auto) checkOnceMore(rec);
  engine.stop();
  panel.setLevel(0);
  setMode('idle');
  setStatus(() => t('stopped'));
  if (!rec.samples) return;
  $('save').hidden = false;
  addAudio(rec.paragraph, concat(rec.chunks));
}

/** Makes a paragraph playable: from `source` (a file), or else the samples themselves. */
function addAudio(paragraph, pcm, source = wav(pcm)) {
  const audio = {
    url: URL.createObjectURL(source),
    seconds: pcm.length / RATE,
    outline: outline(pcm),
    video: source.type.startsWith('video'),
  };
  transcript.setAudio(paragraph, audio);
  playing = paragraph;
  player.load(audio);
  return audio;
}

// ---- files ----

async function transcribe(source) {
  if (recording) stopRecording();
  if (mode !== 'idle') return;
  transcript.clear();
  player.hide();
  $('save').hidden = true;
  setMode('preparing');
  setStatus(() => t('loading'));
  const paragraph = transcript.newParagraph(), cleared = () => transcript.last !== paragraph;
  try {
    const pcm = await decode(source).catch(() => {
      throw new Problem('cannotRead');
    });
    if (cleared()) return;
    file = addAudio(paragraph, pcm, source);

    const { lang, found } = picker.choice ?? await detectLanguage(pcm);
    if (cleared()) return;
    const model = picker.choice?.model ?? modelFor(lang);
    if (!engine.isLoaded(model)) setStatus(() => (found ? `${found()} · ${t('downloading')}` : t('downloading')));
    await loadModel(model);
    if (cleared()) return;
    setMode('transcribing');
    setStatus(() => t('transcribing'));
    engine.transcribe(paragraph.id, model, codeFor(model, lang), pcm); // on.transcribed comes when it's done
  } catch (err) {
    if (cleared()) return;
    setMode('idle');
    setStatus(err.say ?? (() => err.message));
  }
}

/** The language of a whole file: from all the speech the detector can take, else from shorter pieces of it. */
async function detectLanguage(pcm) {
  const speech = speechOnly(pcm).length / RATE;
  let first = null, sure = null;
  for (const [seconds, needed] of [[Math.min(30, speech), 0.6], ...CHECKS.toReversed()]) {
    if (seconds < 0.5) continue;
    const result = await check(pcm, seconds, needed);
    first ||= result;
    if (result?.sure) {
      sure = result;
      break;
    }
  }
  const use = (lang, p, found) => {
    panel.showLanguage(codeFor(modelFor(lang), lang), p, sure?.lang === lang);
    return { lang, found };
  };
  if (sure && modelFor(sure.lang)) {
    rememberHeard(sure.lang);
    return use(sure.lang, sure.p, () => t('detected', { language: named(sure.lang, sure.p) }));
  }
  const best = first && !first.sure && likeliest(first);
  if (best && (best.p >= PLAUSIBLE || !remembered())) return use(best.lang, best.p, () => t('notSure', { language: named(best.lang, best.p) }));
  const lang = startingLanguage();
  return use(lang, 0, () => (sure ? t('noModel', { language: named(sure.lang, sure.p) }) : t('notSure', { language: named(lang) })));
}

// ---- controls ----

$('record').addEventListener('click', () => (recording ? stopRecording() : startRecording()));

$('clear').addEventListener('click', () => {
  const next = transcript.clear(recording?.paragraph, recording ? recording.samples / RATE : 0);
  player.hide();
  if (recording) recording.paragraph = next;
  else if (mode === 'transcribing') engine.cancel(); // on.transcribed comes
  else if (mode !== 'starting') {
    setMode('idle');
    setStatus(() => t('ready'));
  }
});

$('save').addEventListener('click', () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(wav(concat(lastRecording.chunks)));
  link.download = `${site}-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.wav`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

$('file').addEventListener('change', ({ target }) => {
  if (target.files[0]) transcribe(target.files[0]);
  target.value = ''; // so the same file can be picked again
});

let over = 0; // dragenter and dragleave also fire for every element in between
document.addEventListener('dragenter', ({ dataTransfer }) => {
  if (!dataTransfer?.types.includes('Files')) return;
  over++;
  $('drop').hidden = mode !== 'idle' && mode !== 'recording';
});
document.addEventListener('dragleave', () => { // a cancelled drag doesn't say what it held
  if (over && --over === 0) $('drop').hidden = true;
});
document.addEventListener('dragover', event => event.preventDefault());
document.addEventListener('drop', event => {
  event.preventDefault();
  over = 0;
  $('drop').hidden = true;
  if (event.dataTransfer.files[0]) transcribe(event.dataTransfer.files[0]);
});

document.documentElement.addEventListener('themechange', () => {
  wave.recolor();
  player.draw();
});

createDisplayMenu($('display'));
onLanguage(() => {
  if (mode === 'idle') showUpcomingModel(); // auto-detect starts from the page's language
});
panel.setMode('loading');
setStatus(() => t('loading'));
picker.restore(savedChoice());
panel.showChoice(picker.choice);
showUpcomingModel();
showIn(document.documentElement.lang); // as first.js found out

engine.ready.then(async threads => {
  panel.setThreads(threads);
  setMode('idle');
  const model = upcomingModel(), kept = await engine.isKept(model);
  if (mode !== 'idle' || model !== upcomingModel()) return;
  showUpcomingModel();
  setStatus(() => t(kept ? 'ready' : 'firstUse'));
  if (kept && picker.choice) loadChoice();
}, err => {
  panel.setMode('failed');
  setStatus(() => `${t('error')}: ${err.message}`);
});

navigator.serviceWorker?.register('/sw.js').catch(err => console.warn('offline use:', err)); // so that it opens without internet
