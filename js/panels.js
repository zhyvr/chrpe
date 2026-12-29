// What the page is doing, in words: the status line, and the language and model beside the transcript.
import { OWN_NAMES } from './languages.js';
import { languageName, megabytes, modelName, number, onLanguage, percent, seconds as inSeconds, t } from './page.js';

const $ = id => document.getElementById(id);

// When the page changes its language, each of these shows again what it showed last, the latest one last.
const shown = new Map();
const kept = show => {
  const showAndKeep = (...args) => {
    shown.delete(show);
    shown.set(show, args);
    show(...args);
  };
  return showAndKeep;
};
onLanguage(() => {
  for (const [show, args] of [...shown]) show(...args);
});

/** What the badge says; the page's colors follow the mode, too. */
const BADGES = {
  loading: 'loading', idle: 'ready', starting: 'working', recording: 'live', preparing: 'working', transcribing: 'working', failed: 'error',
};
export const setMode = kept(mode => {
  document.body.dataset.mode = mode;
  $('badge').textContent = t(BADGES[mode]);
  $('record-label').textContent = t(mode === 'recording' ? 'stop' : 'record');
});

export const setThreads = kept(n => { $('threads').textContent = t('threads', { count: number(n) }); });

/** say: () => text, so that it can be said in another language, too. */
export const setStatus = kept(say => { $('status').textContent = say(); });

/** The line above the recorder: progress from 0 to 1, or null when there's none. */
export const setProgress = kept((done, say = () => '') => {
  $('progress').textContent = say();
  $('line').classList.toggle('running', done !== null);
  $('line').style.setProperty('--done', done ?? 0);
});
/** The same line's tick, as a level meter. */
export const setLevel = loudness => $('line').style.setProperty('--level', loudness);

export const progressOf = ({ got, total }) => `${number(got / 1e6, 1)} / ${megabytes(total / 1e6)}`;

/** "English (88%)" */
export const named = (code, p) => (p ? `${languageName(code)} (${percent(p)})` : languageName(code));

function showName(code, note) {
  $('language-name').textContent = OWN_NAMES[code];
  $('language-name').lang = code.split(/[-_]/)[0];
  $('language-note').textContent = note;
}

export const showChoice = kept(choice => {
  $('odds').hidden = true;
  $('heard').textContent = '';
  if (choice) return showName(choice.lang, `${languageName(choice.lang)} · ${t('chosen')}`);
  $('language-name').textContent = t('auto');
  $('language-name').lang = '';
  $('language-note').textContent = t('autoNote');
});

/** The language being recognized, before anything is detected; then with how sure that is. */
export const showGuess = kept(code => showName(code, t('detecting')));
export const showLanguage = kept((code, p, sure) => showName(code, t(sure ? 'detected' : 'notSure', { language: named(code, p) })));

/** The detector's last answer: its top five, and how sure the first has to be. */
export const showVerdict = kept(({ top, seconds, needed, sure }) => {
  $('odds').hidden = false;
  $('heard').textContent = t('speech', { time: inSeconds(seconds) });
  $('odds').replaceChildren(...top.map(({ lang, p }, i) => {
    const item = document.createElement('li'), name = document.createElement('span'), odds = document.createElement('span');
    name.textContent = lang === 'other' ? '?' : languageName(lang);
    odds.textContent = i === 0 && !sure ? `${percent(p)} / ${percent(needed)}` : percent(p);
    item.append(name, odds);
    item.style.setProperty('--p', p);
    if (i === 0) {
      item.className = sure ? 'first sure' : 'first';
      item.style.setProperty('--needed', needed);
    }
    return item;
  }));
});

/** state: 'missing' (downloads when needed), { got, total }, 'loading' or 'loaded' */
export const showModel = kept((model, state) => {
  $('model-name').textContent = modelName(model);
  $('model-note').textContent = state.total ? progressOf(state)
    : state === 'loading' ? t('loading')
    : state === 'loaded' ? `${megabytes(model.mb)} · ${t('ready')}`
    : megabytes(model.mb);
});
