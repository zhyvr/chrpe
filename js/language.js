// Which language to recognize in: what was picked, what was detected, and what is remembered (in this browser only).
import { RATE, speechOnly } from './audio.js';
import { base, LIKELY, modelFor, PAGES } from './languages.js';
import { recall, remember } from './memory.js';
import { pageSpeech } from './page.js';

/**
 * What the visitor probably speaks, the likeliest first: the page's language and the browser's. English as the page's comes last:
 * that is what it opens in.
 */
export function likelySpeech() {
  const page = pageSpeech(), browser = LIKELY.map(tag => PAGES[tag].speech);
  return [...new Set(page === 'en' ? [...browser, page] : [page, ...browser])];
}

/**
 * The model's own code for a detected language: for "uz" the variant picked before, else a likely one, else the first.
 * undefined: no model recognizes it.
 */
export function codeFor(lang) {
  const variants = modelFor(lang)?.languages.filter(code => code === lang || base(code) === lang) ?? [];
  return [recall(`variant.${lang}`), ...likelySpeech()].find(code => variants.includes(code)) ?? variants[0];
}
/** A variant picked by hand ("uz-Cyrl") is the one auto-detect uses for its language, too. */
export const rememberVariant = code => remember(`variant.${base(code)}`, code);

/** The last language that was detected for sure. */
export const remembered = () => codeFor(recall('heard'));
export const rememberHeard = lang => remember('heard', lang);

/** Where auto-detect starts from. */
export const startingLanguage = () => remembered() ?? likelySpeech()[0];

// A recording is checked once this much speech was heard ([seconds, probability needed]). Each check hears more and
// can still correct an earlier one: a short clip is often unsure, or wrong.
export const CHECKS = [[1, 0.85], [2, 0.75], [5, 0.6], [10, 0.6], [20, 0.6]];

// An unsure answer only counts from this probability: on 949 unsure clips (0.7-2.5 s) TinyASR's author found the top language
// right in 15-34% of the cases below it, and in 51-55% above.
export const PLAUSIBLE = 0.4;

/**
 * Detects the language of the first `seconds` of speech in `pcm`: { lang, p, top, sure }.
 * undefined: there isn't that much speech yet; null: it can't be told.
 */
export async function verdict(detect, pcm, seconds, needed) {
  const speech = speechOnly(pcm);
  if (speech.length < Math.floor(seconds * RATE)) return undefined;
  const top = await detect(speech.slice(0, seconds * RATE));
  if (!top) return null;
  const [{ lang, p }] = top;
  return { lang, p, top, sure: p >= needed && lang !== 'other' };
}

/** After an unsure verdict: the likeliest language that a model recognizes, if there's anything to it. */
export const likeliest = ({ top }) => top.find(({ lang, p }) => modelFor(lang) && p >= 0.1);
