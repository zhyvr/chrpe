import { base, PAGES } from './languages.js';
import { remember } from './memory.js';
import { createMenu, languageOption } from './menu.js';
import { languageName, onLanguage, plainName, showIn, t } from './page.js';

/**
 * The menu of languages the page can be shown in. Its entries are links to the page in that language, for search engines
 * and new tabs; a click changes the page where it is. What was picked is remembered, and "/" opens in it.
 */
export function createDisplayMenu(root) {
  const current = () => document.documentElement.lang;
  const menu = createMenu(root, {
    onPick(option) {
      remember('page', option.hreflang);
      if (location.pathname !== '/') history.replaceState(null, '', '/'); // "/ckb" would stay in Sorani
      showIn(option.hreflang);
    },
  });

  const speech = Object.values(PAGES).map(page => page.speech);
  // "Serbian (Latin)" where there are two, else just "Arabic"
  const nameOf = code => (speech.filter(other => base(other) === base(code)).length > 1 ? languageName(code) : plainName(code));

  onLanguage(() => {
    const { name } = PAGES[current()];
    menu.button.setAttribute('aria-label', `${t('display')}: ${name}`);
    menu.button.querySelector('span').textContent = name;
    menu.fill(Object.entries(PAGES).map(([tag, page]) => {
      const link = document.createElement('a');
      link.href = `/${tag}`;
      link.hreflang = tag;
      return languageOption(link, { id: `display-${tag}`, lang: tag, own: page.name, here: tag === current() ? page.name : nameOf(page.speech), english: PAGES.en.names[page.speech] });
    }), option => option.hreflang === current());
  });
}
