/* Serves what the reader saved for offline use. It is installed only when somebody saves a
   language, and it never loads anything by itself. */
'use strict';
const READY = 'reader-ready';
/* What is saved: [{name, voice, folder, when}], for one request the most fitting first. Every saved language brings its own
   copy of the page, maybe an older one, so a language gets its own copy, and a voice the files it was saved with. */
async function savedBoxes(group, folder) {
  if (!await caches.has(READY)) return []; const marks = await caches.open(READY);
  const all = await Promise.all((await marks.keys()).map(async (r, i) => { const name = decodeURIComponent(new URL(r.url).pathname.split('/').pop()), m = await (await marks.match(r))?.json().catch(() => null); return {name, voice: name.startsWith('reader-voice-'), folder: m?.folder, when: m?.when || i}; }));
  const rank = m => group ? (m.name.startsWith(`reader-${group}~`) ? 0 : m.voice ? 1 : 2) : m.voice ? 2 : folder && m.folder === folder ? 0 : 1;
  return all.sort((a, b) => rank(a) - rank(b) || b.when - a.when);
}
async function find(url, boxes) {
  const path = url.origin + url.pathname, tries = path.endsWith('/') ? [path + 'index.html'] : [path, path + '.html', path + '/index.html'];
  for (const {name} of boxes) { const box = await caches.open(name); for (const t of tries) { const r = await box.match(t); if (r) return r; } }
  return null;
}
async function answer(e) {
  const url = new URL(e.request.url), page = e.request.mode === 'navigate' ? null : await self.clients.get(e.clientId).catch(() => null), from = new URL(page?.url || url);
  const root = self.registration.scope, first = from.href.startsWith(root) ? from.href.slice(root.length).split(/[?#]/)[0].split('/') : [''], folder = first.length > 1 ? first[0] : '';
  const group = url.searchParams.get('for') || from.searchParams.get('for'), boxes = await savedBoxes(group, folder);
  // A language that is not saved comes from the website, so it is never stuck with another one's older page. Marks from before 29 December 2026 have no folder.
  if (folder && !group && boxes.length && boxes.every(m => m.folder) && !boxes.some(m => !m.voice && m.folder === folder)) try { const r = await fetch(e.request); if (r.ok) return r; } catch { /* no connection */ }
  return await find(url, boxes) || fetch(e.request);
}
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  // Questions about a new version, and saving itself, go to the network.
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin || new URL(e.request.url).searchParams.has('fresh')) return;
  e.respondWith(answer(e));
});
