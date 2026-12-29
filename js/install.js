// "Add to Home Screen", on phones and tablets. Chrome and its relatives on Android do it when asked to. Elsewhere, as on an
// iPhone, only the visitor can, in the browser's own menu: there the button tells how.
{
  const device = navigator.userAgent;
  const apple = /iPhone|iPad|iPod/.test(device) || (/Macintosh/.test(device) && navigator.maxTouchPoints > 1); // iPads say they are Macs
  const isApp = navigator.standalone || matchMedia('(display-mode: standalone)').matches; // opened from the home screen
  const KEY = 'chrpe.installed';
  let offer = null, button = null, how = null;

  const installed = () => {
    try { return localStorage.getItem(KEY) !== null; } catch { return false; } // storage is off
  };
  function setInstalled(yes) {
    try { yes ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY); } catch { /* storage is off */ }
    show();
  }
  function show() {
    if (!button) return;
    button.hidden = isApp || installed();
    if (button.hidden) how.hidden = true;
  }

  // An iPhone's home screen app doesn't share what this browser remembers, such as the page's language. Without a manifest
  // it opens at the address it was added from, which can say the language.
  if (apple) document.querySelector('link[rel=manifest]').remove();

  if (apple || /Android/.test(device)) {
    addEventListener('beforeinstallprompt', event => { // it can come before the page is there
      event.preventDefault(); // the button asks, not the browser
      offer = event;
      setInstalled(false); // or it wouldn't be offered
    });
    addEventListener('appinstalled', () => setInstalled(true));

    document.addEventListener('DOMContentLoaded', () => {
      button = document.getElementById('install');
      how = document.getElementById('install-how');
      show();
      button.addEventListener('click', () => {
        if (offer) {
          offer.prompt();
          offer = null; // each works once
          how.hidden = true;
          return;
        }
        how.hidden = !how.hidden;
        const { lang } = document.documentElement;
        if (apple) history.replaceState(null, '', lang === 'en' ? '/' : `/${lang}`);
      });
    });
  }
}
