// Runs before the first paint: the theme chosen here earlier, if any. Without one the page follows the system.
{
  const root = document.documentElement, system = matchMedia('(prefers-color-scheme: light)');
  const bar = document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'theme-color' })); // of a phone
  let saved = null;
  try { saved = localStorage.getItem('theme'); } catch { /* storage is off */ }
  root.dataset.theme = ['light', 'dark'].includes(saved) ? saved : '';
  const isLight = () => (root.dataset.theme || (system.matches ? 'light' : 'dark')) === 'light';

  function show() {
    document.querySelector('#theme use').setAttribute('href', isLight() ? '#i-moon' : '#i-sun');
    bar.content = getComputedStyle(root).backgroundColor;
    root.dispatchEvent(new Event('themechange')); // canvases have to repaint
  }

  document.addEventListener('DOMContentLoaded', () => {
    show();
    document.getElementById('theme').addEventListener('click', () => {
      root.dataset.theme = isLight() ? 'dark' : 'light';
      try { localStorage.setItem('theme', root.dataset.theme); } catch { /* storage is off */ }
      show();
    });
    system.addEventListener('change', show);
  });
}
