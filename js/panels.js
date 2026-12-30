// What the page is doing: in words in the status line, on the buttons, and on the line above the recorder.
import { megabytes, number, onLanguage, t } from './page.js';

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

/** Whatever takes its time can be stopped, with the button that starts a recording. */
const stops = mode => ['recording', 'preparing', 'transcribing'].includes(mode);
export const setMode = kept(mode => {
  document.body.dataset.mode = mode; // the page's colors follow it, too
  $('record').classList.toggle('stops', stops(mode));
  $('record-label').textContent = t(stops(mode) ? 'stop' : 'record');
});

/** say: () => text, so that it can be said in another language, too. problem: something has gone wrong. */
export const setStatus = kept((say, problem = false) => {
  $('status').textContent = say();
  $('status').classList.toggle('problem', problem);
});

/** What a button does by now: one of the texts, and its icon. */
export function setButton(button, key, icon) {
  const label = button.querySelector('[data-t]');
  label.dataset.t = key; // for when the page changes its language
  label.textContent = t(key);
  button.querySelector('use').setAttribute('href', `#i-${icon}`);
}

/** The line above the recorder: progress from 0 to 1, or null when there's none; in words, `say` how far and `what` it is. */
export const setProgress = kept((done, say = () => '', what = () => '') => {
  if ($('task').textContent !== what()) $('task').textContent = what(); // a screen reader says it every time it's set
  $('progress').textContent = say();
  $('line').classList.toggle('running', done !== null);
  $('line').style.setProperty('--done', done ?? 0);
});
/** The same line's tick, as a level meter. */
export const setLevel = loudness => $('line').style.setProperty('--level', loudness);

export const progressOf = ({ got, total }) => `${number(got / 1e6, 1)} / ${megabytes(total / 1e6)}`;
