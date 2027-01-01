/* "Save for offline". A language is saved in packs: the stories first, then the most common
   words, then rarer ones. Each pack holds only its own words and works without the others; the
   first also holds the page, so it is always part of the first download. Sizes are shown before
   anything loads. Files are stored one by one, so a stopped download goes on where it was, and a
   pack can be used as soon as it is complete. Nothing checks for a new version by itself. A new
   version is stored beside the old one and takes its place only when complete. See FORMAT.md. */
'use strict';
window.readerOffline = ({lang, voice, box, line, words, el, store, own, changed}) => {
  // One box saves the language itself, another the voice for typed text. A voice shares its engine with other voices.
  const group = voice ? `voice-${lang.tag}` : lang.tag, filesAt = voice ? `voice/${lang.tag}/files.json` : `packs/${lang.tag}/files.json`, text = voice ? 'voice' : 'off';
  const packs = voice ? [{bytes: voice.bytes}] : lang.packs, key = 'saving-' + group;
  const READY = 'reader-ready', tongue = document.documentElement.lang || 'en', mb = n => (n / 1e6).toLocaleString(tongue, {maximumFractionDigits: 1, minimumFractionDigits: 1}), count = n => n.toLocaleString(tongue);
  const at = path => new URL(path, document.baseURI).href, mark = name => at('ready/' + encodeURIComponent(name));
  const mine = name => name.startsWith(`reader-${group}~`), cacheOf = list => `reader-${group}~${list.version}`, size = list => list.reduce((n, i) => n + (packs[i]?.bytes || 0), 0);
  const span = n => Array.from({length: Math.min(n, packs.length)}, (_, i) => i), of = x => x?.packs ?? span((x?.level ?? packs.length - 1) + 1); // before 2026-12-27 a level stood for all packs up to it
  const fresh = async () => { const r = await fetch(at(filesAt) + '?fresh=' + Date.now(), {cache: 'no-store'}); if (!r.ok) throw Error(filesAt); return r.json(); };
  const apple = /iP(hone|ad|od)/.test(navigator.userAgent) || /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1, home = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  // One tab at a time saves or deletes. Two at once could mark files as saved that the other one has just deleted.
  const alone = work => navigator.locks ? navigator.locks.request('saving-' + group, {ifAvailable: true}, lock => { if (lock) return work(); says = line('off_elsewhere'); return show(); }) : work();
  const rules = path => /^voice\/|^sw\.js$/.test(path) ? {'content-security-policy': "default-src 'none'; connect-src 'self'; script-src 'self' 'wasm-unsafe-eval'"} : {};
  const short = async blob => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].slice(0, 8).map(x => x.toString(16).padStart(2, '0')).join('');
  // Screen readers hear how it went, from one line that stays while everything around it is drawn again.
  const voiceOver = el('p', 'unseen'); voiceOver.setAttribute('role', 'status'); box.after(voiceOver);
  const tell = part => { voiceOver.textContent = part?.textContent || ''; };
  // The keyboard's place goes to the news, not to a button: the first one could be "Remove".
  const start = () => { const p = box.querySelector('p'); if (!p) return; p.tabIndex = -1; p.focus({preventScroll: true}); };
  const place = () => { if (!box.contains(document.activeElement) && (document.activeElement === document.body || !document.activeElement || document.activeElement.id === 'menu')) start(); };
  const extra = packs.findIndex(p => p.lessons), start_ = () => new Set(extra < 0 ? span(2) : [...span(2), extra]); // the sounds of the lessons
  let going = null, says = null, picked = start_();

  // What is complete and in use: its cache, how many packs, its size and its versions.
  async function ready() {
    if (!await caches.has(READY)) return null; const marks = await caches.open(READY);
    for (const r of await marks.keys()) { const name = decodeURIComponent(new URL(r.url).pathname.split('/').pop()); if (mine(name)) { const m = {versions: {}, ...await (await marks.match(r)).json().catch(() => ({})), name}; m.packs = of(m); m.bytes ??= size(m.packs); return m; } }
    return null;
  }
  const languageSaved = async () => await caches.has(READY) && (await (await caches.open(READY)).keys()).some(r => decodeURIComponent(new URL(r.url).pathname.split('/').pop()).startsWith(`reader-${lang.tag}~`));
  const note = async (name, more) => (await caches.open(READY)).put(mark(name), new Response(JSON.stringify({folder: lang.folder, apart: extra >= 0, ...more}))); // the folder tells sw.js whose files these are
  const hashes = async name => { const out = new Map(); for (const r of await (await caches.open(name)).matchAll()) out.set(r.headers.get('x-hash'), r); return out; };
  const all = async () => { const out = new Map(); for (const n of await caches.keys()) if (n.startsWith('reader-') && n !== READY) for (const [h, r] of await hashes(n)) out.set(h, r); return out; };
  const wanted = (list, to) => list.files.filter(f => to.includes(f[3] || 0)), sum = files => files.reduce((n, f) => n + f[1], 0);
  const missing = async (list, to) => { const have = await all(); return sum(wanted(list, to).filter(f => !have.has(f[2]))); };
  const button = (name, vars, run, cls = '') => { const b = el('button', cls); b.type = 'button'; b.append(line(name, vars)); b.onclick = run; return b; };
  const para = (...parts) => { const p = el('p'); p.append(...parts); return p; };
  const versions = v => v.voice ? line('ver_voice', v) : line('ver_language', {words: v.words || '?', sounds: v.sounds || '?', page: v.page || '?'});

  const title = i => { const start = packs.slice(1, i).reduce((n, q) => n + q.words, 1), p = packs[i]; return p.lessons ? ['pack_lessons', {n: count(p.lessons)}] : i ? ['pack_words', {from: count(start), to: count(start + p.words - 1)}] : ['pack_stories', {n: count(p.words)}]; };
  /* Every pack once, with its own size. Saved ones are checked and locked. `locked` holds all of them still, while a download waits. */
  function choices(now, locked) {
    const set = el('div', 'packs'), have = now ? now.packs : [], boxes = [], go = button('off_save', {mb: ''}, () => { const to = chosen(); if (to.length) now ? add(to) : save(to); }, 'main');
    set.setAttribute('role', 'group'); const chosen = () => span(packs.length).filter(i => !have.includes(i) && boxes[i].checked);
    const count_ = () => { const to = chosen(); go.disabled = !to.length; go.replaceChildren(line(to.length > 1 ? 'pack_go' : to.length ? 'pack_go_one' : 'pack_go_none', {n: to.length, mb: mb(size(to))})); };
    packs.forEach((p, i) => {
      const saved = have.includes(i), row = el('div'), label = el('label'), r = boxes[i] = el('input'), t = el('span'); r.type = 'checkbox'; r.value = i;
      r.checked = saved || (locked || picked).has(i) || !i; r.disabled = saved || !!locked || !i;
      // The common words matter most, so a rarer pack brings them along. They can be unchecked again.
      r.onchange = () => { if (r.checked && !p.lessons) for (let k = 1; k < i; k++) if (!boxes[k].disabled) boxes[k].checked = true; picked = new Set(chosen()); count_(); };
      t.append(line(...title(i)), el('br')); const own = el('small'); own.append(line('pack_size', {mb: mb(p.bytes)})); if (saved || !i) { const b = el('b'); b.append(line(saved ? 'pack_saved' : 'pack_always')); own.append(' · ', b); } t.append(own);
      if (p.lessons) { const about = el('small'); about.append(line('pack_lessons_about')); t.append(el('br'), about); }
      if (p.cover) {
        const [child, film, book] = p.cover, about = el('small'); t.append(el('br'), about);
        about.append(line('pack_good_' + Math.min(i, 4)), el('br'), line('pack_cover', {child, film, book}));
      }
      if (saved) row.className = 'have'; label.append(r, t); row.append(label);
      if (saved && i && !locked) { const gone = button('pack_remove', {}, () => { if (confirm(words('pack_sure', {pack: words(...title(i)), mb: mb(p.bytes)}))) remove(i); }); gone.setAttribute('aria-label', words('pack_remove') + ': ' + words(...title(i))); row.append(gone); }
      set.append(row);
    });
    set.setAttribute('aria-label', words('offline')); count_(); return [set, ...locked || have.length === packs.length ? [] : [go]];
  }
  async function show() {
    if (going) return;
    if (voice && (await all()).has(voice.shared[0])) packs[0].bytes = voice.bytes - voice.shared[1];
    const half = store.get(key, null), now = await ready(), parts = [], name = lang.name; if (going) return;
    if (says) parts.push(para(says));
    // An app on an iPhone's home screen does not share files with Safari, so saving there first avoids paying twice.
    // It is only advice: the button is always there.
    if (half) parts.push(para(line('off_paused', {done: mb(half.done), mb: mb(half.bytes)})), button('off_continue', {left: mb(Math.max(half.bytes - half.done, 1e5))}, () => resume(half), 'main'), button('off_drop', {}, () => dropHalf(half)));
    if (now) {
      const saved = voice ? line(await languageSaved() ? 'voice_saved' : 'voice_saved_only', {mb: mb(now.bytes)}) : line('off_saved', {mb: mb(now.bytes)}); parts.push(para(saved));
      parts.push(para(versions(now.versions)));
      if (packs.length > 1) parts.push(...choices(now, half && new Set(of(half))));
      parts.push(button('off_check', {}, check), button('off_delete', {}, () => { if (confirm(words('off_sure', {name}))) drop(now.name); }));
    } else if (!half) {
      parts.push(para(line(text + '_size', {name, mb: mb(packs[0].bytes)})));
      if (packs.length > 1) parts.push(...choices(null)); else parts.push(button('off_save', {mb: mb(packs[0].bytes)}, () => save([0]), 'main'));
    }
    // The rest is for people who want to know more.
    const more = el('details'), top = el('summary'); top.append(line('off_more')); more.append(top, ...['off_never', ...voice ? [] : ['pack_about', 'pack_percent'], ...apple && !home && !now && !voice ? ['off_home'] : []].map(k => para(line(k))));
    const lost = box.contains(document.activeElement); box.replaceChildren(...parts, more); tell(says); if (lost) place();
  }
  const drop = name => alone(async () => {
    says = null; if (await caches.has(READY)) await (await caches.open(READY)).delete(mark(name)); await caches.delete(name); store.set(key, null); // the mark first: it must never outlive its files
    for (const n of await caches.keys()) if (mine(n)) await caches.delete(n); // an unfinished part of it
    if (await caches.has(READY) && !(await (await caches.open(READY)).keys()).length) { await caches.delete(READY); for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); }
    picked = start_(); changed(); show();
  });
  const remove = i => alone(async () => {
    says = null; const now = await ready(); if (!now) return show(); const c = await caches.open(now.name), left = now.packs.filter(x => x !== i);
    await note(now.name, {packs: left, bytes: size(left), versions: now.versions, when: now.when});
    for (const r of await c.keys()) if (Number((await c.match(r)).headers.get('x-pack')) === i) await c.delete(r);
    picked.delete(i); changed(); show();
  });
  // Only what is unfinished goes; packs already in use stay.
  const dropHalf = half => alone(async () => {
    const now = await ready(); says = null; store.set(key, null); if (now?.name !== half.name) await caches.delete(half.name);
    else { const c = await caches.open(half.name); for (const r of await c.keys()) if (!now.packs.includes(Number((await c.match(r)).headers.get('x-pack')))) await c.delete(r); }
    show();
  });
  // What is new in this part of the menu stays in sight, wherever the button was.
  const seen = () => box.scrollIntoView({block: 'start'});
  const offer = async (list, to, now) => { box.replaceChildren(para(line('off_new')), para(line('ver_here')), para(versions(now.versions)), para(line('ver_there')), para(versions(list.versions || {})),
    button('off_update', {mb: mb(Math.max(await missing(list, to), 1e5))}, () => save(to, list), 'main'), button('off_later', {}, () => show().then(seen))); seen(); };
  const busy = async work => { says = null; box.setAttribute('aria-busy', 'true'); try { return await work(); } catch { says = line('off_failed'); show(); } finally { box.removeAttribute('aria-busy'); } };
  // Before the lessons had a pack of their own, their sounds came with the stories: whoever has them keeps them.
  const kept = now => extra < 0 || now.apart || now.packs.includes(extra) ? now.packs : [...now.packs, extra];
  const check = () => busy(async () => {
    const list = await fresh(), now = await ready(); if (now.name !== cacheOf(list)) return offer(list, kept(now), now);
    // Files can be gone although the rest is there: a browser short of room may delete some.
    const c = await caches.open(now.name), gone = []; for (const f of wanted(list, now.packs)) if (!await c.match(at(f[0]))) gone.push(f);
    if (gone.length) { box.replaceChildren(para(line('off_damaged')), button('off_update', {mb: mb(Math.max(await missing(list, now.packs), 1e5))}, () => save(now.packs, list), 'main'), button('off_later', {}, () => show().then(seen))); start(); return seen(); }
    says = line('off_current'); await show(); return seen();
  });
  // More packs. If the site has changed since, the whole step is shown with its size first.
  const add = to => busy(async () => { const list = await fresh(), now = await ready(); to = [...new Set([...now.name === cacheOf(list) ? now.packs : kept(now), ...to])]; return now.name === cacheOf(list) ? void save(to, list) : offer(list, to, now); });

  // A stopped download goes on. If the site has changed since, less of it can be used, so the size is shown again first.
  const resume = half => busy(async () => {
    const list = await fresh(), to = of(half), now = await ready(), need = await missing(list, to);
    if (cacheOf(list) === half.name && need < half.bytes - half.done + 1e5) return void save(to, list);
    if (now) return offer(list, to, now);
    box.replaceChildren(para(line('off_new')), button('off_save', {mb: mb(Math.max(need, 1e5))}, () => save(to, list), 'main'), button('off_later', {}, () => show().then(seen))); seen();
  });
  const save = (to, list) => alone(() => load(to, list));
  async function load(to, list) {
    says = null; const stop = new AbortController(); going = stop;
    const bar = el('progress'), told_ = el('p'), stopper = button('off_stop', {}, () => stop.abort()); bar.value = 0; bar.setAttribute('aria-label', words('offline')); box.replaceChildren(told_, bar, stopper); tell(line('offline')); stopper.focus({preventScroll: true}); seen();
    let done = 0, coming = 0, drawn = 0, worked = false, renewed = false;
    try {
      list ||= await fresh(); const name = cacheOf(list), files = wanted(list, to), before = await ready(); let total = 0;
      const moving = () => { if (performance.now() - drawn < 200) return; drawn = performance.now(); bar.value = done + coming; told_.replaceChildren(line('off_going', {done: mb(done + coming), mb: mb(total)})); };
      const told = () => { drawn = 0; moving(); store.set(key, {name, done, bytes: total, packs: to}); };
      const old = await all(), c = await caches.open(name), have = await hashes(name), left = [];
      for (const f of files) if (!(have.has(f[2]) && await c.match(at(f[0])))) left.push(f);
      // Only what really comes over the connection is counted: a file that is already on this device is copied.
      total = sum(left.filter(f => !old.has(f[2]))); bar.max = total || 1; told();
      const room = await navigator.storage?.estimate?.().catch(() => null), need = total; // files already here are copied one by one, and a browser that has no room for that says so
      const full_ = () => { says = line('off_space', {mb: mb(Math.max(sum(left) - done, 1e5))}); };
      if (room?.quota && room.quota - room.usage < need * 1.05) { says = line('off_space', {mb: mb(need)}); throw Error('room'); }
      const fetchAll = part => Promise.all(Array.from({length: 4}, async () => {
        for (let f; (f = part.shift());) {
          const [path, bytes, hash, pack = 0] = f; let body = old.get(hash), type = body?.headers.get('content-type');
          if (body) body = await body.clone().blob();
          else { const r = await fetch(`${at(path)}?fresh=${hash}`, {signal: stop.signal, cache: 'no-store'}); if (!r.ok) throw Error(path); type = r.headers.get('content-type') || 'application/octet-stream'; // Every byte that arrives moves the bar, also inside a large file.
            const reader = r.body?.getReader(), got = []; let here = 0;
            if (reader) try { for (let x; !(x = await reader.read()).done;) { got.push(x.value); here += x.value.length; coming += x.value.length; moving(); } } finally { coming -= here; }
            body = reader ? new Blob(got) : await r.blob(); }
          if (body.size !== bytes) throw Error('size ' + path);
          if (crypto.subtle && await short(body) !== hash) throw Error('content ' + path); // a copy in between may be out of date
          if (stop.signal.aborted) throw Error('stopped');
          try { await c.put(at(path), new Response(body, {headers: {'content-type': type, 'x-hash': hash, 'x-pack': String(pack), 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', ...rules(path)}})); } catch (e) { if (e.name === 'QuotaExceededError') full_(); throw e; }
          if (!old.has(hash)) { done += bytes; told(); }
        }
      }));
      const inUse = async part => {
        for (const f of wanted(list, part)) if (!await c.match(at(f[0]))) throw Error('gone ' + f[0]);
        await navigator.serviceWorker.register(at('sw.js'), {scope: at('./'), updateViaCache: 'all'}); await navigator.serviceWorker.ready;
        await note(name, {packs: part, bytes: sum(wanted(list, part)), versions: list.versions || {}, when: before?.name === name && before.when || Date.now()});
      };
      // Pack by pack, so each can be used as soon as it is complete. A new version waits until all of it is here.
      const swap = before && before.name !== name, full = new Set(before && !swap ? before.packs : []);
      for (const i of [...new Set(to)].sort((x, y) => x - y)) { await fetchAll(left.filter(f => (f[3] || 0) === i)); full.add(i); if (!swap) await inUse([...full].sort((x, y) => x - y)); }
      if (swap) { await inUse([...full]); await (await caches.open(READY)).delete(mark(before.name)); await caches.delete(before.name); }
      for (const other of await caches.keys()) if (mine(other) && other !== name) await caches.delete(other); // older unfinished parts, which may have been of use until now
      store.set(key, null); navigator.storage?.persist?.().catch(() => {}); worked = true; renewed = !!swap && !voice; changed(); document.dispatchEvent(new Event('reader-saved'));
    } catch (e) { if (!stop.signal.aborted) says ||= line(e.name === 'QuotaExceededError' ? 'off_space' : 'off_failed', {mb: '?'}); stop.abort(); }
    going = null;
    // The page on the screen is still the old one. It opens again by itself, unless the reader's own text would be lost.
    if (worked && renewed) { if (!own()) { try { sessionStorage.setItem('reader-renewed', '1'); } catch { /* the page then opens without a word about it */ } return location.reload(); } says = line('off_updated'); }
    await show(); if (worked && renewed) box.querySelector('p').after(button('off_open_new', {}, () => location.reload(), 'main'));
    if (worked) tell(box.querySelector('p')); start(); seen();
  }
  if (voice) document.addEventListener('reader-saved', () => { if (!says) show(); }); // "also without a connection" depends on the language
  return show();
};
