// Everything about languages is in one file, languages.json: the speech models and what they recognize, the languages'
// own names, and all texts of the page in every language it can be shown in.
const data = await fetch('/languages.json').then(res => (res.ok ? res.json() : Promise.reject(new Error(`languages.json: ${res.status}`)))).catch(err => {
  document.documentElement.classList.remove('waiting');
  document.getElementById('status').textContent = err.message;
  throw err;
});

/** { file, mb, languages }: a file on Hugging Face, its size, and the codes of what it recognizes. */
const MODELS = data.models;
/** What each of those codes stands for, in the language itself. */
export const OWN_NAMES = data.languages;
/** tag -> { name, speech, texts, names, plain, numbers }; see page.js. */
export const PAGES = data.pages;

/** The languages the visitor's browser is set to, as far as the page comes in them: as tags in PAGES, the first one first. */
export const LIKELY = (() => {
  // "zh-TW" is written like "zh-Hant", and "sr" like "sr-Cyrl"
  const written = tag => {
    try {
      const { language, script } = new Intl.Locale(tag).maximize();
      return `${language}-${script}`;
    } catch { return null; } // browsers let their users type anything there
  };
  const pages = new Map(Object.keys(PAGES).map(tag => [written(tag), tag])).set('ku-Arab', 'ckb').set('no-Latn', 'nb');
  return [...new Set(navigator.languages.map(tag => pages.get(written(tag))))].filter(Boolean);
})();

/** "uz-Cyrl" -> "uz", "sr_latn" -> "sr" */
export const base = code => code.split(/[-_]/)[0];

// The model for each language the detector can name ("uz", "ku-Sorani"): the first one that has it.
const modelOf = new Map();
for (const model of MODELS) {
  for (const code of model.languages) {
    for (const key of [code, base(code)]) if (!modelOf.has(key)) modelOf.set(key, model);
  }
}
export const modelFor = lang => modelOf.get(lang);
