// The dotted sheet behind the title. It drifts on its own; sound runs along it, from now (the right edge, where it all
// meets) back over the last few seconds, and makes it swell.
// It is some 25,000 dots on a wide screen: too many canvas calls for every frame, so they go into a pixel buffer.

const LINES = 48, RED = 9; // every 9th line is red
const GAP = 5; // px between the dots of a line
const SECONDS = 5, RATE = 30; // how much sound it shows, in levels per second
const EASE = 0.3; // how far a level moves towards the sound

const lines = Array.from({ length: LINES }, (_, i) => {
  const v = i / (LINES - 1), red = i % RED === RED >> 1;
  // sin(a + b) = sin a cos b + cos a sin b: with b's part ready, a dot takes no trigonometry
  const turn = b => [Math.cos(b), Math.sin(b)];
  return {
    v, red,
    // Each line's dots start a little further along, so that they don't line up into columns where the lines meet.
    shift: i * 0.618 % 1 * GAP,
    swell: turn(2.1 * v), roll: turn(-3 * v), ripple: turn(9 * v),
    every: red ? 2 : 1, long: red ? 3 : 1.6 - 0.3 * v, tall: red ? 1.4 : 1.6 - 0.3 * v,
    alpha: red ? 0.9 : 1 - 0.65 * v,
  };
}).reverse(); // the far ones first: what comes later is in front

export function createWave(canvas) {
  const ctx = canvas.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const levels = new Float32Array(SECONDS * RATE + 2);
  let head = 0, part = 0, target = 0, rise = 0, level = 0, heardAt = -Infinity; // part: how far the next level is along
  let width = 0, height = 0, scale = 1, blue, red, time = 0, before = 0, frame = 0, visible = true, paused = false;
  let image = null, pixels, columns, rows; // the buffer, and its size (asking `image` for it is slow)

  /** A rectangle, with soft edges where it covers only part of a pixel. All in pixels of the canvas. */
  function dot(x, y, long, tall, color, alpha) {
    const right = Math.min(x + long, columns), bottom = Math.min(y + tall, rows);
    for (let row = Math.max(0, Math.floor(y)); row < bottom; row++) {
      const covered = alpha * (Math.min(row + 1, bottom) - Math.max(row, y));
      for (let col = Math.floor(x); col < right; col++) {
        const at = row * columns + col, a = covered * (Math.min(col + 1, right) - Math.max(col, x));
        const under = (pixels[at] >>> 24) / 255;
        // The colors aren't mixed: the one that shows more has the pixel.
        pixels[at] = 255 * (a + under - a * under) << 24 | (a > under / 2 ? color : pixels[at] & 0xffffff);
      }
    }
  }

  function paint() {
    if (!image) return;
    pixels.fill(0);
    for (let j = 0, x = GAP / 2; x < width; j++, x += GAP) {
      const u = x / width, open = (1 - u) ** 1.35, fade = Math.min(1, u / 0.06, (1 - u) / 0.05);
      const back = Math.max(0, (1 - u) * SECONDS * RATE - part), k = Math.floor(back), f = back - k;
      const at = n => levels[(head - n + levels.length * 2) % levels.length];
      const loud = at(k) * (1 - f) + at(k + 1) * f;

      const base = height * (0.24 - 0.02 * open), spread = height * (0.006 + 0.62 * open) * (1 + 0.35 * loud);
      const swell = 6.6 * u + 2.6 + 0.28 * time, a = height * (0.03 + 0.12 * open) * (1 + 1.1 * loud);
      const roll = 10.5 * u - 0.19 * time, b = height * 0.05 * (0.1 + open);
      const ripple = 46 * u + 7 * time, c = height * 0.075 * loud * (0.2 + open);
      const swell0 = a * Math.sin(swell), swell1 = a * Math.cos(swell);
      const roll0 = b * Math.sin(roll), roll1 = b * Math.cos(roll);
      const ripple0 = c * Math.sin(ripple), ripple1 = c * Math.cos(ripple);
      for (const l of lines) {
        if (j % l.every) continue;
        const y = base + spread * l.v
          + swell0 * l.swell[0] + swell1 * l.swell[1]
          + roll0 * l.roll[0] + roll1 * l.roll[1]
          + ripple0 * l.ripple[0] + ripple1 * l.ripple[1];
        dot((x + l.shift) * scale, y * scale, l.long * scale, l.tall * scale, l.red ? red : blue, l.alpha * fade);
      }
    }
    ctx.putImageData(image, 0, 0);
  }

  function tick(now) {
    frame = requestAnimationFrame(tick);
    const passed = Math.min(0.1, (now - before) / 1000);
    if (passed < 0.03) return; // 30 frames a second will do: the processor is there for the recognition
    before = now;
    time += passed * (now - heardAt < SECONDS * 1000 ? 1.6 : 1);
    if (now - heardAt > 200) target = 0;
    for (part += passed * RATE; part >= 1; part--) {
      // Eased twice: a sound comes and goes in a curve, without a step in the lines.
      rise += (target - rise) * EASE;
      level += (rise - level) * EASE;
      levels[head = (head + 1) % levels.length] = level;
    }
    paint();
  }

  function run() {
    cancelAnimationFrame(frame);
    if (visible && !paused && !still.matches) frame = requestAnimationFrame(tick);
  }

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    scale = Math.min(1.5, window.devicePixelRatio || 1); // more isn't seen in dots, but is in the time they take
    canvas.width = columns = Math.ceil(width * scale);
    canvas.height = rows = Math.ceil(height * scale);
    image = columns && rows ? ctx.createImageData(columns, rows) : null;
    pixels = image && new Uint32Array(image.data.buffer);
    paint();
  }

  function recolor() {
    const style = getComputedStyle(canvas);
    [blue, red] = ['--wave-blue', '--wave-red'].map(name => {
      const [r, g, b] = style.getPropertyValue(name).match(/\d+/g);
      return b << 16 | g << 8 | r; // the order of a pixel's bytes
    });
    paint();
  }

  recolor();
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    run();
  }, { rootMargin: '-64px 0px 0px' }).observe(canvas); // the header covers the top
  still.addEventListener('change', run);

  return {
    recolor,
    /** Stands still for as long as the processor is needed elsewhere: its movement slows a transcription down by a tenth. */
    pause(yes) {
      paused = yes;
      run();
    },
    /** Sound right now, 0..1; call it again within 200 ms or it dies down. */
    push(loudness) {
      target = loudness;
      heardAt = performance.now();
    },
  };
}
