// Runs before anything shows: which language the page opens in. The one in the address ("/ckb", where search engines and
// links lead), else the one picked here before, else English. js/page.js then puts the texts in.
// An iPhone's home screen app always starts at the address it was added from: there, what was picked since comes first.
{
  const root = document.documentElement;
  const tags = Array.from(document.querySelectorAll('link[hreflang]'), link => new URL(link.href).pathname.slice(1) || 'en');
  const picked = () => {
    try { return localStorage.getItem('chrpe.page'); } catch { return null; } // storage is off
  };

  window.setPageLanguage = tag => {
    root.lang = tag;
    root.dir = ['ar', 'ckb', 'fa', 'he', 'ur'].includes(tag) ? 'rtl' : 'ltr';
  };

  const address = location.pathname.split('/')[1];
  if (address && !tags.includes(address)) history.replaceState(null, '', '/'); // there is no such page
  setPageLanguage((navigator.standalone ? [picked(), address] : [address, picked()]).find(tag => tags.includes(tag)) ?? 'en');
  if (root.lang !== 'en') {
    root.classList.add('waiting'); // for its texts: no glimpse of the English ones, which are in index.html
    const texts = Object.assign(document.createElement('link'), { rel: 'preload', as: 'fetch', crossOrigin: 'anonymous', href: '/languages.json' });
    document.head.append(texts); // before anything else
  }
}
