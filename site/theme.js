// The background of the device and the Reader's own letters, unless the reader chose otherwise. Runs before the page is drawn, so it never flashes.
try { if (JSON.parse(localStorage.getItem('reader-letters')) === 'device') document.documentElement.dataset.letters = 'device'; } catch { /* private window */ }
try { const t = JSON.parse(localStorage.getItem('reader-theme')) ?? ''; t ? document.documentElement.dataset.theme = t : delete document.documentElement.dataset.theme; } catch { /* private window */ }
try { const d = document.documentElement.dataset, p = JSON.parse(localStorage.getItem('reader-palette')); if (p === 'usual' || p === 'redgreen' || p === 'blueyellow') d.palette = p; } catch { /* private window */ }
