import { base, MODELS, OWN_NAMES, PAGES } from './languages.js';
import { createMenu, languageOption } from './menu.js';
import { languageName, megabytes, modelName, onLanguage, t } from './page.js';

/**
 * The menu of languages to recognize, by model.
 * onChange(choice): { model, lang }, or null for auto-detect; also kept in `choice`.
 */
export function createPicker(root, { onChange }) {
  const menu = createMenu(root, { onPick: option => pick(option.choice) });
  let choice = null;

  const isChoice = other => other?.lang === choice?.lang && other?.model === choice?.model;

  function pick(next) {
    if (isChoice(next)) return;
    choice = next;
    show();
    onChange(choice);
  }

  function show() {
    const own = choice ? OWN_NAMES[choice.lang] : t('auto'), here = choice ? languageName(choice.lang) : '';
    menu.button.querySelector('.own').textContent = own;
    menu.button.querySelector('.here').textContent = here === own ? '' : here;
    menu.select(option => isChoice(option.choice));
  }

  function groupOf(model, i) {
    const group = document.createElement('div'), title = document.createElement('p');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', modelName(model));
    title.className = 'group';
    title.setAttribute('aria-hidden', 'true');
    for (const text of [modelName(model), megabytes(model.mb)]) title.append(Object.assign(document.createElement('span'), { textContent: text }));
    group.append(title, ...model.languages.map(lang => Object.assign(
      languageOption(document.createElement('div'), {
        id: `language-${i}-${lang}`, lang: base(lang), own: OWN_NAMES[lang], here: languageName(lang), english: PAGES.en.names[lang],
      }),
      { choice: { model, lang } },
    )));
    return group;
  }

  onLanguage(() => {
    const auto = Object.assign(languageOption(document.createElement('div'), { id: 'language-auto', lang: '', own: t('auto') }), { choice: null });
    menu.fill([auto, ...MODELS.map(groupOf)], option => isChoice(option.choice));
    show();
  });

  return {
    get choice() {
      return choice;
    },
    /** Sets the choice that is shown, without calling onChange. */
    restore(saved) {
      choice = saved;
      show();
    },
    set disabled(disabled) {
      menu.button.disabled = disabled;
      if (disabled) menu.close({ refocus: false });
    },
  };
}
