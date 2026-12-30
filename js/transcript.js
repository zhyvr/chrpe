const isBreak = word => word.text.startsWith('\n');
// Words are written apart, except parts of one word (Khmer syllables, Chinese characters) and around line breaks.
const gap = (before, word) => (before && !word.join && !isBreak(word) && !isBreak(before) ? ' ' : '');

const reduced = matchMedia('(prefers-reduced-motion: reduce)');

/**
 * The recognized text: one paragraph per recording or file. `root` holds only what is shown while there's no text.
 * onPlay(paragraph, seconds): a word of a paragraph that has audio was clicked. onChange(): there's other text now.
 */
export function createTranscript(root, { onPlay, onChange }) {
  const empty = root.firstElementChild;
  let paragraphs = [], cleared = [], lastId = 0, follow = true;
  let lit = null, turnedAt = -Infinity; // the word being played, and when the text was last scrolled to one

  function span(className, text = '') {
    const el = document.createElement('span');
    el.className = className;
    el.textContent = text;
    return el;
  }

  function add({ title = '', from = 0, id = ++lastId } = {}) {
    const el = document.createElement('p'), [final, open, tail] = ['final', 'open', 'tail'].map(name => span(name));
    el.dir = 'auto';
    if (title) el.append(Object.assign(span('source', title), { dir: 'auto' }));
    el.append(final, open, tail);
    root.append(el);
    // from: words that start earlier (in seconds) are left out; awaited: the recognizer still has some for it
    const paragraph = { id, title, from, el, final, open, tail, words: [], audio: null, awaited: false };
    paragraphs.push(paragraph);
    return paragraph;
  }

  function append(paragraph, words) {
    const nodes = document.createDocumentFragment();
    for (const word of words) {
      if (word.start < paragraph.from) continue;
      nodes.append(gap(paragraph.words.at(-1), word));
      if (isBreak(word)) nodes.append(word.text);
      else nodes.append(word.el = span('word', word.text));
      paragraph.words.push(word);
    }
    paragraph.final.append(nodes);
  }

  function replace(paragraph, words) {
    if (paragraph.final.contains(lit)) lit = null;
    paragraph.words = [];
    paragraph.final.textContent = '';
    append(paragraph, words);
  }

  // The words that can still change: the open sentence, and after it what was only just heard.
  function draft(paragraph, open = [], tail = []) {
    let before = paragraph.words.at(-1);
    for (const [el, words] of [[paragraph.open, open], [paragraph.tail, tail]]) {
      let text = '';
      for (const word of words) {
        if (word.start < paragraph.from) continue;
        text += gap(before, word) + word.text;
        before = word;
      }
      el.textContent = text;
    }
  }

  const find = id => [...paragraphs, ...cleared].find(p => p.id === id);
  const textOf = ({ final, open, tail }) => (final.textContent + open.textContent + tail.textContent).trim();

  function update() {
    empty.hidden = paragraphs.some(({ el }) => el.textContent);
    if (follow) root.scrollTop = root.scrollHeight;
    onChange();
  }

  /** What was cleared is gone for good. */
  function forget() {
    for (const { audio } of cleared) if (audio) URL.revokeObjectURL(audio.url);
    cleared = [];
  }

  function drop(paragraph) {
    paragraph.el.remove();
    if (paragraph.audio) URL.revokeObjectURL(paragraph.audio.url);
    paragraphs = paragraphs.filter(p => p !== paragraph);
  }

  root.addEventListener('scroll', () => {
    follow = root.scrollTop + root.clientHeight >= root.scrollHeight - 40;
  });
  let pressed = null;
  root.addEventListener('pointerdown', event => { pressed = event; });
  root.addEventListener('click', ({ target, detail, clientX, clientY }) => {
    if (!target.classList.contains('word')) return;
    if (detail && pressed && Math.hypot(clientX - pressed.clientX, clientY - pressed.clientY) > 4) return; // text was selected, up to here
    const paragraph = paragraphs.find(p => p.el.contains(target));
    if (paragraph.audio) onPlay(paragraph, paragraph.words.find(word => word.el === target).start);
  });

  function isInView(el) {
    const word = el.getBoundingClientRect(), view = root.getBoundingClientRect();
    return word.top >= view.top && word.bottom <= view.bottom;
  }

  return {
    get last() {
      return paragraphs.at(-1);
    },
    get hasText() {
      return paragraphs.some(({ words, open, tail }) => words.length || open.textContent || tail.textContent);
    },
    /** All of it, as it's copied and saved. */
    get text() {
      return paragraphs.map(textOf).filter(Boolean).join('\n\n');
    },
    /** The name of the file it is from, if it's all from one. */
    get title() {
      return paragraphs.length === 1 ? paragraphs[0].title : '';
    },

    /** Where the words of the next recording, or of a file with this title, go. */
    newParagraph(title) {
      forget();
      const last = paragraphs.at(-1);
      if (last && !last.words.length && !last.awaited) drop(last);
      return add({ title });
    },

    /** The recognizer is through with a recording. If there were no words in it, it makes room for what has begun since. */
    finish(id) {
      const paragraph = find(id);
      if (!paragraph) return;
      paragraph.awaited = false;
      if (!paragraph.words.length && paragraphs.slice(0, -1).includes(paragraph)) drop(paragraph);
    },

    /** What the recognizer reports about a paragraph; ignored once that is gone. reset: it starts over. */
    apply({ paragraph: id, events, reset }) {
      const paragraph = find(id);
      if (!paragraph) return;
      if (reset) replace(paragraph, []), draft(paragraph);
      for (const event of events) {
        if (event.type === 'commit') append(paragraph, event.words), draft(paragraph);
        else if (event.type === 'replace') replace(paragraph, event.words), draft(paragraph);
        else if (event.type === 'partial') draft(paragraph, event.open, event.tail);
      }
      update();
    },

    /** Its words can be clicked from now on. */
    setAudio(paragraph, audio) {
      paragraph.audio = audio;
      paragraph.el.classList.add('playable');
    },

    /** Marks the word being played. The text follows along, unless the reader has scrolled away from it. */
    highlight(paragraph, seconds) {
      const { words } = paragraph;
      let lo = 0, hi = words.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (words[mid].start <= seconds) lo = mid + 1;
        else hi = mid;
      }
      while (lo && !words[lo - 1].el) lo--;
      const next = lo ? words[lo - 1].el : null;
      if (next === lit) return;
      const now = performance.now(), along = !lit || isInView(lit) || now - turnedAt < 1000; // it may still be scrolling
      lit?.classList.remove('now');
      next?.classList.add('now');
      if (next && along && !isInView(next)) {
        const down = next.getBoundingClientRect().top - root.getBoundingClientRect().top - root.clientHeight / 4;
        root.scrollBy({ top: down, behavior: reduced.matches ? 'instant' : 'smooth' });
        turnedAt = now;
      }
      lit = next;
    },

    /**
     * Removes all text; until something new begins, restore() brings it back. A recording that is still going on continues in
     * the paragraph returned, from `seconds` on: then there's no way back.
     */
    clear(recording = null, seconds = 0) {
      forget();
      for (const { el } of paragraphs) el.remove();
      lit?.classList.remove('now');
      lit = null;
      cleared = paragraphs;
      paragraphs = [];
      if (recording) forget();
      const next = recording && add({ from: seconds, id: recording.id });
      update();
      return next;
    },
    get canRestore() {
      return cleared.some(textOf);
    },
    restore() {
      paragraphs = cleared;
      cleared = [];
      root.append(...paragraphs.map(({ el }) => el));
      update();
    },
  };
}
