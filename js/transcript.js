const isBreak = word => word.text.startsWith('\n');
// Words are written apart, except parts of one word (Khmer syllables, Chinese characters) and around line breaks.
const gap = (before, word) => (before && !word.join && !isBreak(word) && !isBreak(before) ? ' ' : '');

/**
 * The recognized text: one paragraph per recording. `root` holds only the hint shown while there's no text.
 * onPlay(paragraph, seconds): a word of a paragraph that has audio was clicked.
 */
export function createTranscript(root, { onPlay }) {
  const hint = root.firstElementChild;
  let paragraphs = [], lastId = 0, follow = true;

  function add(from = 0, id = ++lastId) {
    const el = document.createElement('p');
    const [final, open, tail] = ['final', 'open', 'tail'].map(name => {
      const part = document.createElement('span');
      part.className = name;
      return part;
    });
    el.append(final, open, tail);
    root.append(el);
    // from: words that start earlier (in seconds) are left out
    const paragraph = { id, from, el, final, open, tail, words: [], audio: null };
    paragraphs.push(paragraph);
    return paragraph;
  }

  function append(paragraph, words) {
    const nodes = document.createDocumentFragment();
    for (const word of words) {
      if (word.start < paragraph.from) continue;
      nodes.append(gap(paragraph.words.at(-1), word));
      if (isBreak(word)) nodes.append(word.text);
      else {
        word.el = document.createElement('span');
        word.el.className = 'word';
        word.el.textContent = word.text;
        nodes.append(word.el);
      }
      paragraph.words.push(word);
    }
    paragraph.final.append(nodes);
  }

  function replace(paragraph, words) {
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

  function update() {
    hint.hidden = paragraphs.some(p => p.el.textContent);
    if (follow) root.scrollTop = root.scrollHeight;
  }

  root.addEventListener('scroll', () => {
    follow = root.scrollTop + root.clientHeight >= root.scrollHeight - 40;
  });
  root.addEventListener('click', ({ target }) => {
    if (!target.classList.contains('word')) return;
    const paragraph = paragraphs.find(p => p.el.contains(target));
    if (paragraph.audio) onPlay(paragraph, paragraph.words.find(word => word.el === target).start);
  });

  let lit = null;

  return {
    get last() {
      return paragraphs.at(-1);
    },

    /** Where the next recording's words go. */
    newParagraph() {
      const last = paragraphs.at(-1);
      if (last && !last.words.length) last.el.remove(), paragraphs.pop();
      return add();
    },

    /** What the recognizer reports about a paragraph; ignored once that is gone. reset: it starts over. */
    apply({ paragraph: id, events, reset }) {
      const paragraph = paragraphs.find(p => p.id === id);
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

    /** Marks the word being played. */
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
      lit?.classList.remove('now');
      next?.classList.add('now');
      lit = next;
    },

    /** Removes all text. A recording that is still going on continues in the paragraph returned, from `seconds` on. */
    clear(recording = null, seconds = 0) {
      for (const { el, audio } of paragraphs) {
        el.remove();
        if (audio) URL.revokeObjectURL(audio.url);
      }
      paragraphs = [];
      lit = null;
      const next = recording && add(seconds, recording.id);
      update();
      return next;
    },
  };
}
