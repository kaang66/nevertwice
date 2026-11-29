// Aussehen wählen: ?look=mappe (oder schild, aushang, arbio) gilt ab da auf allen Seiten dieses Browsers. Steht im Kopf, damit nichts umspringt.
(() => {
  const gewaehlt = new URLSearchParams(location.search).get('look');
  let look = gewaehlt;
  try { if (gewaehlt) localStorage.setItem('look', gewaehlt); else look = localStorage.getItem('look'); } catch { /* privater Modus: dann gilt es nur für diese Seite */ }
  document.documentElement.dataset.look = look || 'arbio';
})();
