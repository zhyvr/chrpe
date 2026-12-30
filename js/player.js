import { clock, onLanguage, t } from './page.js';

const STEP = 4; // px between the columns of the outline

/**
 * Plays a recording or a file, with its outline to scrub in; a video shows in `film`.
 * audio: { url, seconds, outline, video }. onTime(seconds, loudness) follows along while it plays.
 */
export function createPlayer(root, film, { onTime }) {
  const media = film.querySelector('video'), seek = root.querySelector('input'), canvas = root.querySelector('canvas');
  const button = root.querySelector('button'), icon = button.querySelector('use'), time = root.querySelector('.time');
  const ctx = canvas.getContext('2d');
  let audio = null, frame = 0;

  function draw() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!audio || !width) return;
    const scale = window.devicePixelRatio || 1;
    canvas.width = width * scale;
    canvas.height = height * scale;
    ctx.scale(scale, scale);
    const style = getComputedStyle(canvas), played = media.currentTime / audio.seconds * width;
    for (let x = 0; x < width; x += STEP) {
      ctx.fillStyle = style.getPropertyValue(x < played ? '--played' : '--unplayed');
      const at = x => x / width * audio.outline.length;
      const pieces = audio.outline.subarray(Math.floor(at(x)), Math.ceil(at(x + STEP)));
      const loud = pieces.reduce((sum, piece) => sum + piece, 0) / pieces.length;
      const dots = Math.round(loud * (height / 2 - 1) / STEP);
      for (let i = -dots; i <= dots; i++) ctx.fillRect(x, height / 2 - 1 + i * STEP, 2, 2);
    }
  }

  function show() {
    const now = Math.min(media.currentTime, audio.seconds);
    seek.value = now;
    time.textContent = `${clock(now)} / ${clock(audio.seconds)}`;
    seek.setAttribute('aria-valuetext', time.textContent);
    draw();
    return now;
  }

  function follow() {
    const now = show();
    onTime(now, audio.outline[Math.floor(now / audio.seconds * audio.outline.length)] ?? 0);
    frame = media.paused ? 0 : requestAnimationFrame(follow);
  }

  const nameButton = () => button.setAttribute('aria-label', t(media.paused ? 'play' : 'pause'));
  onLanguage(() => {
    nameButton();
    if (audio) show();
  });

  function setPlaying(playing) {
    icon.setAttribute('href', playing ? '#i-pause' : '#i-play');
    nameButton();
    if (playing && !frame) follow();
  }
  media.addEventListener('play', () => setPlaying(true));
  media.addEventListener('pause', () => setPlaying(false));

  const play = () => media.play().catch(() => {}); // it can be cleared or replaced before it starts
  const toggle = () => (media.paused ? play() : media.pause());
  button.addEventListener('click', toggle);
  media.addEventListener('click', toggle);
  seek.addEventListener('input', () => {
    media.currentTime = seek.value;
    cancelAnimationFrame(frame); // follow() starts over
    follow();
  });
  new ResizeObserver(draw).observe(canvas);

  return {
    draw,
    pause: () => media.pause(),

    load(next) {
      if (next === audio) return;
      audio = next;
      media.src = next.url;
      film.hidden = !next.video;
      root.hidden = false;
      seek.max = next.seconds;
      show();
    },

    playFrom(seconds) {
      media.currentTime = seconds;
      play();
    },

    hide() {
      media.pause();
      media.removeAttribute('src');
      media.load();
      audio = null;
      cancelAnimationFrame(frame);
      frame = 0;
      film.hidden = root.hidden = true;
    },
  };
}
