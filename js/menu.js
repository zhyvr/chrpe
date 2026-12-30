import { onLanguage } from './page.js';

const whenIdle = window.requestIdleCallback ?? setTimeout; // Safari has only the second

// "Türkçe" is found by "turkce", and Kurdish or Persian also when typed with an Arabic keyboard's letters.
const plain = text => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').toLowerCase();

function span(className, text) {
  const el = document.createElement('span');
  el.className = className;
  el.textContent = text;
  return el;
}

/**
 * An option of a menu: a language's name for itself and, if that's another, its name `here`.
 * It is also found by its English name.
 */
export function languageOption(el, { id, lang, own, here = own, english = '' }) {
  const tick = span('tick', ''), name = span('own', own);
  tick.innerHTML = '<svg class="icon"><use href="#i-check"/></svg>';
  name.lang = lang;
  name.dir = 'auto';
  el.className = 'option';
  el.id = id;
  el.setAttribute('role', 'option');
  el.append(tick, name);
  if (here !== own) el.append(' ', span('here', here));
  el.name = plain(own);
  el.words = plain(`${own} ${here} ${english}`);
  return el;
}

/**
 * A button and, under it, a searchable list of options.
 * make(): the options. isPicked(option): whether it's the one picked. onPick(option): one was clicked, or chosen with Enter.
 */
export function createMenu(root, { make, isPicked, onPick }) {
  const button = root.querySelector('button'), menu = root.querySelector('.menu');
  const search = menu.querySelector('input'), list = menu.querySelector('[role=listbox]');
  const none = menu.querySelector('.none');
  let options = [], madeIn = null, active = null; // madeIn: the language the page was in then

  // There are many: they are made once the page has nothing better to do, or else when the menu is opened.
  function fill() {
    const { lang } = document.documentElement;
    if (madeIn === lang) return;
    madeIn = lang;
    options = make();
    list.replaceChildren(...options);
  }
  onLanguage(() => whenIdle(fill));

  const shown = () => options.filter(option => !option.hidden);

  function setActive(option, reveal = true) {
    active?.classList.remove('active');
    active = option;
    if (!active) return search.removeAttribute('aria-activedescendant');
    active.classList.add('active');
    search.setAttribute('aria-activedescendant', active.id);
    if (reveal) active.scrollIntoView({ block: 'nearest' });
  }

  function filter() {
    const typed = plain(search.value).trim(), words = typed.split(/\s+/);
    for (const option of options) option.hidden = !words.every(word => option.words.includes(word));
    none.hidden = shown().length > 0;
    list.scrollTop = 0;
    setActive(shown().find(option => option.name.startsWith(typed)) ?? shown()[0]);
  }

  function open() {
    fill();
    for (const option of options) option.setAttribute('aria-selected', String(isPicked(option)));
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    search.value = '';
    const room = window.innerHeight - list.getBoundingClientRect().top - 16; // down to the edge of the window
    list.style.maxHeight = `${Math.max(200, Math.min(420, room))}px`;
    filter();
    setActive(options.find(isPicked));
    if (!matchMedia('(pointer: coarse)').matches) search.focus({ preventScroll: true }); // a touch keyboard would cover the list
  }

  function close({ refocus = true } = {}) {
    if (menu.hidden) return;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (refocus) button.focus({ preventScroll: true });
  }

  button.addEventListener('click', () => (menu.hidden ? open() : close()));
  search.addEventListener('input', filter);
  list.addEventListener('click', event => {
    const option = event.target.closest('[role=option]');
    if (!option || event.ctrlKey || event.metaKey || event.shiftKey) return; // a link opens in a new tab
    event.preventDefault();
    close();
    onPick(option);
  });
  list.addEventListener('pointermove', ({ target }) => {
    const option = target.closest('[role=option]');
    if (option && option !== active) setActive(option, false);
  });
  root.addEventListener('keydown', event => {
    if (menu.hidden) {
      if (event.key === 'ArrowDown') event.preventDefault(), open();
      return;
    }
    const visible = shown(), at = visible.indexOf(active);
    const move = { ArrowDown: at + 1, ArrowUp: at - 1, PageDown: at + 8, PageUp: at - 8 }[event.key];
    if (move !== undefined) setActive(visible[Math.max(0, Math.min(visible.length - 1, move))]);
    else if (event.key === 'Enter' && active) active.click();
    else if (event.key === 'Escape') close();
    else return;
    event.preventDefault();
  });
  document.addEventListener('pointerdown', ({ target }) => {
    if (!root.contains(target)) close({ refocus: false });
  });
  root.addEventListener('focusout', ({ relatedTarget }) => {
    if (relatedTarget && !root.contains(relatedTarget)) close({ refocus: false });
  });

  return { button, close };
}
