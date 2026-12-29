// The language the page is shown in: its texts, its names for languages, and how it writes numbers.
import { base, PAGES } from './languages.js';

const root = document.documentElement, listeners = [];
let page = PAGES[root.lang];

/** A text, with its {placeholders} filled in. */
export const t = (key, values = {}) => page.texts[key].replace(/\{(\w+)\}/g, (whole, name) => values[name] ?? whole);
export const languageName = code => page.names[code] ?? code;
/** Without the script or dialect: "sr_latn" is "Serbian". */
export const plainName = code => page.plain[base(code)] ?? languageName(base(code));
export const modelName = model => [...new Set(model.languages.map(plainName))].join(page.numbers.comma);
/** The page's own language, as one to recognize: what its visitor probably speaks. */
export const pageSpeech = () => page.speech;

const digits = text => (page.numbers.digits ? text.replace(/\d/g, digit => page.numbers.digits[digit]) : text);
export const number = (n, places = 0) => digits(n.toFixed(places).replace('.', page.numbers.decimal));
export const percent = p => page.numbers.percent.replace('{n}', number(100 * p));
export const megabytes = mb => page.numbers.megabytes.replace('{n}', number(mb, 1));
export const seconds = s => page.numbers.seconds.replace('{n}', number(s, 1));
export const clock = s => digits(`${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);

/** Whatever a script has written on the page, it writes again in here when the language changes. */
export const onLanguage = listener => listeners.push(listener);

/** Shows the page in a language: one of the tags in PAGES. */
export function showIn(tag) {
  page = PAGES[tag];
  setPageLanguage(tag); // in first.js
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const el of document.querySelectorAll('[data-label]')) el.setAttribute('aria-label', t(el.dataset.label));
  for (const el of document.querySelectorAll('[data-placeholder]')) el.placeholder = t(el.dataset.placeholder);
  for (const listener of listeners) listener();
  root.classList.remove('waiting');

  document.title = `${t('searchTitle')} | Chrpe`;
  document.querySelector('meta[name=description]').content = t('searchDescription');
  let canonical = document.querySelector('link[rel=canonical]');
  if (!canonical) document.head.append(canonical = Object.assign(document.createElement('link'), { rel: 'canonical' }));
  canonical.href = document.querySelector('link[hreflang=x-default]').href + (tag === 'en' ? '' : tag);
}

/** An error to show: its text, in the language the page is in by then. */
export class Problem extends Error {
  say = () => t(this.message);
}
