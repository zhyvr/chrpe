import { likelySpeech } from './language.js';
import { base, OWN_NAMES, PAGES } from './languages.js';
import { createMenu, languageOption } from './menu.js';
import { languageName, onLanguage, t } from './page.js';

/**
 * The menu of languages to recognize. It begins with those the visitor probably speaks.
 * onChange(choice): the code of a language, or null for auto-detect; also kept in `choice`.
 */
export function createPicker(root, { onChange }) {
  const menu = createMenu(root, { make, isPicked: option => option.choice === choice, onPick: option => pick(option.choice) });
  let choice = null, found = null; // what auto-detect has found

  function make() {
    const likely = likelySpeech();
    return [null, ...new Set([...likely, ...Object.keys(OWN_NAMES)])].map(code => {
      const option = languageOption(document.createElement('div'), code
        ? { id: `language-${code}`, lang: base(code), own: OWN_NAMES[code], here: languageName(code), english: PAGES.en.names[code] }
        : { id: 'language-auto', lang: '', own: t('auto') });
      option.classList.toggle('likely', !code || likely.includes(code));
      return Object.assign(option, { choice: code });
    });
  }

  function pick(next) {
    if (next === choice) return;
    choice = next;
    found = null;
    show();
    onChange(choice);
  }

  function show() {
    const [name, note] = choice ? [OWN_NAMES[choice], languageName(choice)] : found ? [languageName(found), t('auto')] : [t('auto'), ''];
    menu.button.querySelector('.own').textContent = name;
    menu.button.querySelector('.here').textContent = note === name ? '' : note;
  }
  onLanguage(show);

  return {
    get choice() {
      return choice;
    },
    /** Sets the choice that is shown, without calling onChange. */
    restore(saved) {
      choice = saved;
      show();
    },
    /** Shows what auto-detect has found: a code, or null while it's looking. */
    showFound(code) {
      found = code;
      show();
    },
    set disabled(disabled) {
      menu.button.disabled = disabled;
      if (disabled) menu.close({ refocus: false });
    },
  };
}
