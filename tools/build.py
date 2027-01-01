"""Build the site into web/dist/.

    python web/tools/build.py [--out FOLDER]

Every folder in web/languages/ with a language.json becomes a language. Nothing
is synthesized here: run record.py first for languages with a voice. Ends by
running check_site.py and fails if that finds a problem.
"""
from __future__ import annotations

import argparse
from datetime import date
import hashlib
import html
import json
import re
import shutil
import struct
import sys
import tempfile
import unicodedata
from pathlib import Path

from lessons import add_lessons, no_tiles
from common import (DIST, LANGUAGES, RECORDINGS, ROOT, VOICES, WEB, ends_sentence, language, messages, read_passages, read_words,
                    shard_of, tokenize, word_key)
from check_site import check

HEAR_PICTURE = "ear"  # The picture on the "hear this" buttons, from site/pictures: "ear" or "speaker".
SITE = WEB / "site"
SHARD_WORDS = 250          # Words in one word file, about 25 KB.
RARE_BYTES = 60_000        # The same past the first COMMON words: a text needs only a few of those.
COMMON_BYTES = 30_000      # The common words: a text needs many, but not all, so small files save data.
PART_BYTES = 1_000_000     # The voice is stored in parts of this size, so a stopped download goes on near its end.
COMMON = 1000
# Words are saved in packs, the most common first: 1,000, the next 2,500, the next 6,500, then 10,000 at a time.
PACKS = (1000, 2500, 6500)
LATER = 10_000
FIRST = "en-US"


def dump(path: Path, value) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    path.write_text(text, encoding="utf-8")
    return len(text.encode("utf-8"))


def write_audio(path: Path, clips: dict) -> int:
    """clips: name to (mp3 bytes, timings, word starts or None). See FORMAT.md."""
    index, sound = {}, b""
    for name, (data, times, starts) in clips.items():
        index[name] = [len(sound), len(data), times] + ([starts] if starts else [])
        sound += data
    head = json.dumps(index, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(struct.pack(">I", len(head)) + head + sound)
    return path.stat().st_size


def packs_of(words: list[dict]) -> list[list[dict]]:
    """The word list in packs. Words without a rank belong to the stories and go into the first."""
    ordered = sorted(words, key=lambda w: w.get("rank") or 0)
    found, start = [], 0
    while start < len(ordered):
        size = PACKS[len(found)] if len(found) < len(PACKS) else LATER
        size += sum(not w.get("rank") for w in ordered) if not found else 0
        found.append(ordered[start:start + size])
        start += size
    return found


def version_of(tag: str, part: str, files: list[Path], base: Path) -> str:
    """A date for people, kept in versions.json: it changes only when the files do."""
    path = LANGUAGES / tag / "versions.json"
    known = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    total = hashlib.sha256()
    for file in sorted(files):
        total.update(file.relative_to(base).as_posix().encode() + file.read_bytes())
    old, stamp = known.get(part, {}), total.hexdigest()[:16]
    if old.get("hash") != stamp:
        day = date.today().isoformat()
        again = old.get("version", "").split(".") if old.get("version", "").startswith(day) else None
        known[part] = {"version": day if again is None else f"{day}.{int(again[1]) + 1 if len(again) > 1 else 2}", "hash": stamp}
        path.write_text(json.dumps(known, indent=1) + "\n", encoding="utf-8")
    return known[part]["version"]


def interface(tag: str) -> dict:
    base = json.loads((LANGUAGES / FIRST / "ui.json").read_text(encoding="utf-8"))["strings"]
    path = LANGUAGES / tag / "ui.json"
    own = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"status": "untranslated", "strings": {}}
    unknown = set(own["strings"]) - set(base)
    if unknown:
        raise SystemExit(f"{path}: unknown keys {sorted(unknown)}")
    if tag.split("-")[0] == "en":
        return {"lang": tag, "status": own["status"], "english": [], "strings": base | own["strings"]}
    return {"lang": tag if own["strings"] else "en", "status": own["status"],
            "english": [k for k in base if k not in own["strings"]] if own["strings"] else list(base),
            "strings": base | own["strings"]}


def build_language(tag: str, out: Path) -> dict:
    settings, words, passages = language(tag), read_words(tag), read_passages(tag)
    folder = RECORDINGS / tag
    index = json.loads((folder / "index.json").read_text(encoding="utf-8")) if (folder / "index.json").exists() else {}
    if settings.get("voice") and not index:
        print(f"  {tag}: no recordings found; building it as text only")
    by_key = {w["word"]: w for w in words}
    used = list(dict.fromkeys(word_key(w) for p in passages for _, w, _ in tokenize(p["text"])))
    missing = [w for w in used if w not in by_key]
    if missing:
        raise SystemExit(f"{tag}: passage words missing from words.jsonl: {missing}")

    slow = settings.get("record", {}).get("slowSentences")
    clip = lambda name: ((folder / f"{index[name]['stamp']}.mp3").read_bytes(), index[name]["times"], index[name].get("starts"))
    chunk_of, chunk, size, sizes, pack_of = {}, {}, 0, [], {}
    tiers = packs_of(words)

    def close(tier):
        nonlocal chunk, size
        if chunk:
            pack_of[f"audio/w{len(sizes):03d}.bin"] = tier
            sizes.append(write_audio(out / f"audio/w{len(sizes):03d}.bin", chunk))
        chunk, size = {}, 0

    # Words of the sample passages come first and together, then the packs, the most common words first.
    order = [(0, key) for key in used] + [(t, w["word"]) for t, tier in enumerate(tiers, 1) for w in tier if w["word"] not in set(used)]
    for n, (tier, key) in enumerate(order):
        if n and tier != order[n - 1][0]:
            close(order[n - 1][0])
        limit = COMMON_BYTES if n < COMMON else RARE_BYTES
        for i in range(len(by_key[key]["variants"])):
            name = f"{key}~{i}"
            if name not in index:
                continue
            data = clip(name)
            if size and size + len(data[0]) > limit:
                close(tier)
            chunk_of[name] = len(sizes)
            chunk[name] = data
            size += len(data[0])
    close(order[-1][0])

    entries, choices = {}, LANGUAGES / tag / "choices.txt"
    choices = {w for line in choices.read_text(encoding="utf-8").splitlines() if line[:1] != "#" for w in line.split()} if choices.exists() else set()
    for word in words:
        variants = []
        for i, v in enumerate(word["variants"]):
            small = {}
            if v.get("pieces"):
                small["p"] = v["pieces"]
            for short, long in (("b", "breaks"), ("w", "form"), ("m", "meaning")):
                if v.get(long):
                    small[short] = v[long]
            if f"{word['word']}~{i}" in chunk_of:
                small["a"] = chunk_of[f"{word['word']}~{i}"]
            variants.append(small)
        entries[word["word"]] = {"v": variants} | ({"c": 1} if word["word"] in choices else {})
    shards, shard_sizes = [], []
    for t, tier in enumerate(tiers, 1):
        shards.append(-(-len(tier) // SHARD_WORDS))
        files = [{} for _ in range(shards[-1])]
        for w in tier:
            files[shard_of(w["word"], shards[-1])][w["word"]] = entries[w["word"]]
        for n, f in enumerate(files):
            pack_of[f"words/{t}-{n:03d}.json"] = t
            shard_sizes.append(dump(out / f"words/{t}-{n:03d}.json", f))

    listed = []
    for p in passages:
        tokens = tokenize(p["text"])
        firsts = [0] + [i + 1 for i in range(len(tokens) - 1) if ends_sentence(tokens, i)]
        names = [f"passage:{p['id']}:{n}" for n in firsts]
        whole = all(n in index for n in names)
        chosen = p.get("variants", {})
        rows = []
        for i, (before, word, after) in enumerate(tokens):
            v = int(chosen.get(str(i), -1))
            if v < 0:  # German "Weg" and "weg": use the form that was written.
                forms = [x.get("form", word_key(word)) for x in by_key[word_key(word)]["variants"]]
                v = forms.index(word) if word in forms else 0
            rows.append([before, word, after, v])
        dump(out / f"passages/{p['id']}.json", {
            "id": p["id"], "words": rows, "sentences": firsts if whole else [],
            "entries": {k: entries[k] for k in dict.fromkeys(word_key(w) for _, w, _ in tokens)}})
        if whole:
            write_audio(out / f"audio/p-{p['id']}.bin", {
                f"{n}{pace}": clip(name + pace) for pace in [""] + ([f"@{slow}"] if slow and all(f"{x}@{slow}" in index for x in names) else [])
                for n, name in zip(firsts, names)})
        listed.append({"id": p["id"], "title": p["title"]})

    lone = folder / "sounds/index.json"  # single sounds, made by cut_sounds.py
    lone = json.loads(lone.read_text(encoding="utf-8")) if lone.exists() else {}
    if lone:
        used_sounds = {p[1] for w in words for v in w["variants"] for p in v.get("pieces") or []}
        write_audio(out / "audio/sounds.bin", {k: ((folder / f"sounds/{v['stamp']}.mp3").read_bytes(), v["times"], None)
                                               for k, v in lone.items() if k in used_sounds})
    spoken_silent = "'silent_'" in (SITE / "app.js").read_text(encoding="utf-8")  # "E is silent here." goes along only when the page can say it
    said = {k[4:]: clip(k)[:2] + (None,) for k in index if k.startswith("say:") and k != "say:beta" and (spoken_silent or not k.startswith("say:silent_"))}
    if missing := set(messages(tag)) - set(said):
        raise SystemExit(f"{tag}: record the menu again, missing {sorted(missing)}")
    if said:
        write_audio(out / "audio/say.bin", said)
    if "say:beta" in index:  # the message of a language in early development, played from the note at the top
        write_audio(out / "audio/beta.bin", {"beta": clip("say:beta")[:2] + (None,)})
    counts = {"words": len(entries), "recorded": len({n.rpartition("~")[0] for n in chunk_of})}
    dump(out / "ui.json", interface(tag))
    if (LANGUAGES / tag / "meanings.json").exists():
        shutil.copyfile(LANGUAGES / tag / "meanings.json", out / "meanings.json")
    if (folder / "pieces.bin").exists():  # pieces of words, for words without a recording: see pieces.py
        shutil.copyfile(folder / "pieces.bin", out / "audio/pieces.bin")
    if (WEB / "letters" / f"{tag}.bin").exists():  # a small Phonetisaurus model for words outside the list
        shutil.copyfile(WEB / "letters" / f"{tag}.bin", out / "letters.bin")
    size_of = lambda name: (out / f"audio/{name}.bin").stat().st_size if (out / f"audio/{name}.bin").exists() else 0
    dump(out / "pack.json", {k: settings[k] for k in ("tag", "name", "englishName", "dir", "script", "fonts", "status",
                                                     "voice", "deviceVoices", "credits")}
         | {"sounds": bool(lone), "soft": json.loads(soft.read_text(encoding="utf-8")) if (soft := folder / "sounds/soft.json").exists() else [], "pieces": (out / "audio/pieces.bin").exists(), "says": bool(said), "choices": bool(choices), "meanings": (out / "meanings.json").exists(), "letters": (out / "letters.bin").exists(), "bytes": {"words": sizes, "pieces": size_of("pieces"), "sounds": size_of("sounds")}, "counts": counts, "shards": shards, "passages": listed})
    add_lessons(out, LANGUAGES / tag / "lessons", lambda name: clip(name) if name in index else None)  # lesson.js shows them
    no_tiles(out, Path(__file__).resolve().parent / "no-tiles.json")
    lessons = len(list((out / "lessons").glob("*.json")))  # their sounds are a pack of their own, after the words
    pack_of |= {f"audio/{f.name}": len(tiers) + 1 for f in (out / "audio").glob("*.bin") if f.name.startswith(("l-", "p-lesson-"))}
    print(f"  {tag}: {counts['words']} words, {counts['recorded']} recorded, {sum(shards)} word files (largest "
          f"{max(shard_sizes) / 1000:.0f} KB), {len(sizes)} audio files (largest {max(sizes, default=0) / 1000:.0f} KB)")
    known = json.loads((SITE / "mouth-shapes.json").read_text(encoding="utf-8"))["phonemes"]
    plain = lambda s: "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) not in ("Mn", "Lm"))
    lost = sorted({s for w in words for v in w["variants"] for p in v.get("pieces") or [] for s in p[1].split()
                   if s not in known and plain(s) not in known and not (len(plain(s)) == 2)})
    if lost:
        print(f"      no mouth shape for: {' '.join(lost)}")
    return {"tag": tag, "folder": settings["folder"], "name": settings["name"], "englishName": settings["englishName"],
            "credits": settings["credits"], "voice": settings.get("voice"), "recorded": settings.get("recorded") or settings.get("voice"),  # recordings may have a voice of their own
            "lessons": lessons, "pack_of": pack_of, "pack_words": [len(used)] + [sum(bool(w.get("rank")) for w in t) or len(t) for t in tiers]}


BY = '<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>'
BY_SA = '<a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>'
SUMMARY = f"""<h2>In short</h2><p>This site is free to use, copy, change and share, also in paid work, if you give credit and
follow the license of each part. Nothing here is limited to non-commercial use.</p>
<p>The code is open: <a href="https://github.com/RAAWRdotCOM/RAAWR-Web">github.com/RAAWRdotCOM/RAAWR-Web</a></p>
<table><tr><th>Part</th><th>License</th></tr>
<tr><td>The page, its code and the moving mouth</td><td><a href="licenses/GPL-3.0.txt">GNU GPL, version 3</a>. Source code: <a href="https://github.com/RAAWRdotCOM/RAAWR-Web">RAAWR-Web on GitHub</a></td></tr>
<tr><td>Word lists and pronunciations (the <code>words</code> and <code>passages</code> files)</td><td>{BY_SA}</td></tr>
<tr><td>Recordings (the <code>audio</code> files) and the stories</td><td>{BY}</td></tr></table>
<p>The parts are separate files that the page reads. Each keeps its own license. Credit this site as
“Reader, by Dyslexia Reader Project contributors” and keep the credits below. The files are served as they were written or made, so the page's
files are also its source code.</p>
<p>There is no warranty. The makers of the sources below did not check or endorse this site.</p>"""


def licences(packs: list[dict]) -> str:
    e = html.escape
    link = lambda c: f'<a href="{e(c["url"])}">{e(c["name"])}</a>' if c.get("url") else e(c["name"])
    row = lambda *cells: "<tr>" + "".join(f"<td>{c}</td>" for c in cells) + "</tr>"
    table = lambda rows: "<table><tr><th>What</th><th>Source</th><th>License</th></tr>" + "".join(rows) + "</table>"
    body = ["<h1>Sources and licenses</h1>", '<p><a href="index.html">Back to the reader</a></p>',
            SUMMARY, "<h2>The page</h2>", table([
                row("Mouth shapes (<code>mouth-shapes.json</code>)",
                    'Made from the JD3 speaker of <a href="https://github.com/TUD-STKS/VocalTractLab-dev">VocalTractLab</a> '
                    "(commit aee1d91). Two shapes for R are drawn by this project from its shapes.",
                    '<a href="licenses/GPL-3.0.txt">GPL-3.0</a>'),
                row("Mouth drawing (<code>mouth.js</code>)", "This project, built on the shapes above. "
                    "Head, nose, throat, voice box and air are drawn by this project.",
                    '<a href="licenses/GPL-3.0.txt">GPL-3.0</a>'),
                row("3D mouth (<code>mouth3d-head.json</code>, <code>mouth3d-view.js</code>), only for people who choose it",
                    '<a href="https://github.com/google/GNM">GNM Head 4.0</a>, by Google, reduced to the mouth and posed by this project. '
                    'The positions were guided by the 75-speaker scans of Lim and others (2021), CC BY 4.0, and then adjusted.',
                    '<a href="licenses/GNM-Apache-2.0.txt">Apache 2.0</a>'),
                row("Page, styles and sample passages", "Dyslexia Reader Project contributors. The stories were written for it.",
                    'Page and styles: <a href="licenses/GPL-3.0.txt">GPL-3.0</a>. Stories: ' + BY),
                row("Speech in the browser (<code>voice/engine</code>), only for people who save a voice",
                    '<a href="https://github.com/microsoft/onnxruntime">ONNX Runtime Web</a> 1.31.1, by Microsoft',
                    '<a href="licenses/ONNX-Runtime-MIT.txt">MIT</a>'),
                row("Letters (<code>fonts</code>)", '<a href="https://www.brailleinstitute.org/freefont/">Atkinson Hyperlegible</a>, by the Braille Institute of America, in the files of '
                    '<a href="https://fontsource.org/">Fontsource</a>. Other signs use the fonts on your device.',
                    '<a href="licenses/Atkinson-OFL-1.1.txt">SIL OFL 1.1</a>')]),
            "<p>The mouth files are served in the form used to edit them, so the files themselves are their source code. "
            "The mouth view is approximate and is a teaching picture, not a medical one.</p>"]
    for p in packs:
        rows = [row("Voice (computer-made recordings)", link(p["recorded"]), e(p["recorded"]["licence"]))] if p["recorded"] else []
        rows += [row(e(c["what"]), link(c), e(c["licence"])) for c in p["credits"]]
        if (LANGUAGES / p["tag"] / "coverage.json").exists():
            rows.append(row("How much of real texts each word pack covers: our own counts of running words, no text included. Children's and older books are mostly from before 1930, so newer books will differ",
                            'Books: <a href="https://www.gutenberg.org/">Project Gutenberg</a>. Subtitles: <a href="https://github.com/hermitdave/FrequencyWords">FrequencyWords</a>, from OpenSubtitles 2018'
                            + ('. Books since 1980: <a href="https://books.google.com/ngrams/">Google Books Ngrams</a>, American English, 2020' if p["tag"] == "en-US" else ""),
                            "Public domain in the USA; " + BY_SA + ('; <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a>' if p["tag"] == "en-US" else "")))
        if (VOICES / p["tag"] / "voice.json").exists():
            rows.append(row("Voice for typed text", f'{link(p["voice"])}, stored in smaller numbers by this project', e(p["voice"]["licence"])))
            rows.append(row("Letters to sounds, for words outside the list", 'A <a href="https://github.com/AdolfVonKleist/Phonetisaurus">Phonetisaurus</a> (by Josef Novak, BSD 3-Clause) '
                            'model trained by this project on <a href="https://github.com/CUNY-CL/wikipron">WikiPron</a> (from Wiktionary)', BY_SA))
        body += [f'<h2><span lang="{e(p["tag"])}">{e(p["name"])}</span></h2>', table(rows)]
    body.append("<p>Pronunciations were combined, split into letters and sounds, and edited by this project. Word files "
                "that hold Wiktionary material are offered under CC BY-SA 4.0.</p><p>Except as specified above, all recordings you hear in the Reader were made by computer, with the voices "
                "named above. Several of those voices learned from real people who shared their recordings, and we are grateful to them. "
                "Contributors have also recorded sounds for internal quality control. Those recordings are not part of the published work.</p>"
                '<p>Full texts kept here as their licenses ask: <a href="licenses/CMUdict.txt">CMU Pronouncing Dictionary</a>, '
                '<a href="licenses/Apache-2.0.txt">Apache 2.0</a>, <a href="licenses/GPL-3.0.txt">GPL-3.0</a>.</p>')
    return ('<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" '
            'content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" '
            "content=\"default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'\"><title>Sources and licenses</title>"
            '<link rel="icon" href="icon.svg"><link rel="stylesheet" href="app.css"><script src="theme.js"></script></head><body><main class="doc">'
            + "\n".join(body) + "</main></body></html>\n")


NOT_FOUND = {"en": ("Page not found", "Open the Reader"), "de": ("Seite nicht gefunden", "Reader öffnen"), "fr": ("Page introuvable", "Ouvrir le Reader"), "es": ("Página no encontrada", "Abrir el Reader"), "pt": ("Página não encontrada", "Abrir o Reader")}


def not_found(listing: list[dict]) -> str:
    """404.html: what a host shows for an address that does not exist. Its links start at the top
    of the site, because the wrong address can be in any folder."""
    e, rows = html.escape, []
    for one in listing:
        lang = interface(one["tag"])["lang"]
        said, go = NOT_FOUND.get(lang.split("-")[0], ("", one["name"]))
        flag = f'<img src="/flag-{one["flag"]}.svg" alt="" width="48" height="32">' if one.get("flag") else ""
        rows.append(f'<section lang="{e(lang)}"><h2>{e(said or one["name"])}</h2><a href="/{one["folder"]}/">{flag}<span>{e(go)}<small>{e(one["name"])}</small></span></a></section>')
    return ('<!DOCTYPE html>\n<html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" '
            'content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" '
            "content=\"default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'\">"
            '<meta name="robots" content="noindex,nofollow"><title>Page not found – Reader</title><link rel="icon" href="/icon.svg">'
            '<link rel="stylesheet" href="/app.css"><script src="/theme.js"></script></head><body><main class="lost"><h1>Reader</h1>'
            + "".join(rows) + "</main></body></html>\n")


def landing(page: str, pack: dict) -> str:
    """The page at /de-de/ and so on: the same page, in that language before anything loads."""
    e, own = html.escape, interface(pack["tag"])
    words = own["strings"]
    page = page.replace('<html lang="en"', f'<html lang="{e(own["lang"])}" data-language="{e(pack["tag"])}"')
    page = page.replace("<!--BASE-->", '<base href="../">').replace("<title>Reader</title>", f"<title>{e(words['title'])} – {e(pack['name'])}</title>")
    page = re.sub(r'(<meta name="description" content=")[^"]*', lambda m: m[1] + e(words["intro"]), page)
    page = re.sub(r'(data-ui="(\w+)">)[^<]*', lambda m: m[1] + e(words[m[2]]), page)
    page = page.replace('data-failed="This language could not load. Check the connection." data-again="Try again"', f'data-failed="{e(words["language_failed"])}" data-again="{e(words["try_again"])}"')
    return re.sub(r'(data-ui-label="(\w+)" aria-label=")[^"]*', lambda m: m[1] + e(words[m[2]]), page)


def listed(out: Path, paths: list[Path], pack=lambda name: 0) -> dict:
    """What a save button stores: path, size, a short hash and the pack of every file."""
    files = [[n := p.relative_to(out).as_posix(), p.stat().st_size, hashlib.sha256(p.read_bytes()).hexdigest()[:16], pack(n)] for p in paths]
    return {"version": hashlib.sha256(json.dumps(files).encode()).hexdigest()[:12], "bytes": sum(f[1] for f in files), "files": files}


def split(file: Path) -> int:
    """Cut a large file into file.00, file.01, ... and return how many. A second call only counts them."""
    if file.exists():
        data = file.read_bytes()
        for n in range(0, -(-len(data) // PART_BYTES)):
            file.with_name(f"{file.name}.{n:02d}").write_bytes(data[n * PART_BYTES:(n + 1) * PART_BYTES])
        file.unlink()
    return len(list(file.parent.glob(file.name + ".[0-9][0-9]")))


def voices(out: Path, listing: list[dict]) -> None:
    """The optional voices for typed text, made by make_voice.py. See FORMAT.md."""
    ready = [one for one in listing if (VOICES / one["tag"] / "voice.json").exists()]
    if not ready:
        return
    folder = out / "voice"
    shutil.copytree(SITE / "voice", folder, ignore=shutil.ignore_patterns("package.json", ".*"))
    for name in ("engine.js", "engine.bin"):
        shutil.copyfile(VOICES / "engine" / name, folder / name)
    split(folder / "engine.bin")
    shared = sorted(p for p in folder.iterdir() if p.is_file())
    for one in ready:
        shutil.copytree(VOICES / one["tag"], folder / one["tag"], ignore=shutil.ignore_patterns(".*"))
        about = json.loads((folder / one["tag"] / "voice.json").read_text(encoding="utf-8"))
        cut = {}
        for file in [folder / "engine.bin", *sorted((folder / one["tag"]).iterdir())]:
            if file.name == "engine.bin" or file.stat().st_size > PART_BYTES:
                cut[file.relative_to(out).as_posix()] = split(file)
        dump(folder / one["tag"] / "voice.json", about | {"cut": cut})
        own = sorted((folder / one["tag"]).iterdir())
        files = listed(out, shared + own)
        files["versions"] = {"voice": version_of(one["tag"], "voice", shared + own, out)}
        dump(folder / one["tag"] / "files.json", files)
        engine = [f for f in files["files"] if f[0].startswith("voice/engine.bin.")]
        one["voice"] = {"bytes": files["bytes"], "shared": [engine[0][2], sum(f[1] for f in engine)]}
        print(f"  {one['tag']}: voice for typed text, {files['bytes'] / 1e6:.2f} MB")


def digest(folder: Path) -> str:
    total = hashlib.sha1()
    for path in sorted(folder.rglob("*")):
        if path.is_file():
            total.update(str(path.relative_to(folder)).encode() + path.read_bytes())
    return total.hexdigest()[:10]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--out", type=Path, default=None)
    parser.add_argument("--public", action="store_true", help='only the languages with "public": true, into web/public')
    options = parser.parse_args()
    final = (options.out or (WEB / "public" if options.public else DIST)).resolve()
    if final.exists() and any(final.iterdir()) and not (final / "packs").is_dir():
        raise SystemExit(f"{final} is not a built site; not replacing it")
    out = Path(tempfile.mkdtemp(prefix="site-"))
    tags = sorted((p.parent.name for p in LANGUAGES.glob("*/language.json")
                   if not options.public or language(p.parent.name).get("public")),
                  key=lambda t: (t != FIRST, not language(t).get("voice") or "after" in language(t), language(t)["englishName"]))
    packs = [build_language(tag, out / "packs" / tag) for tag in tags]
    listing = [{k: p[k] for k in ("tag", "folder", "name", "englishName")} | {"version": digest(out / "packs" / p["tag"])} for p in packs]
    for one in listing:  # a flag, and the name of the language in its own voice
        about = language(one["tag"])
        if "flag" in about:
            one["flag"] = about["flag"]
            shutil.copyfile(SITE / f"flag-{about['flag']}.svg", out / f"flag-{about['flag']}.svg")
        one |= {k: about[k] for k in ("group", "region", "note", "noteLang", "borrowed", "draft", "beta") if k in about}  # languages of one group share a line in the menu
    names = {}
    for one in listing:
        folder = RECORDINGS / one["tag"]
        if "says" in language(one["tag"]):
            v = json.loads((folder / "index.json").read_text(encoding="utf-8"))["say:name"]
            names[one["tag"]] = ((folder / f"{v['stamp']}.mp3").read_bytes(), v["times"], None)
            one["said"] = True
    write_audio(out / "names.bin", names)
    for name in ("app.css", "theme.js", "marks.js", "app.js", "join.js", "pieces.js", "meanings.js", "lesson.js", "board.js", "maze.js", "bigword.js", "light.js", "help.js", "mouth.js", "mouth-shapes.json", "mouth3d.css", "mouth3d.js", "mouth3d-view.js", "mouth3d-head.json", "mouth3d.png", "icon.svg", "offline.js", "sw.js", "app.webmanifest",
                 "icon-180.png", "icon-192.png", "icon-512.png"):
        shutil.copyfile(SITE / name, out / name)
    shutil.copytree(SITE / "fonts", out / "fonts", ignore=shutil.ignore_patterns(".*"))
    voices(out, listing)
    # The size of saving a language, for its button: its pack and the page. The pages themselves are not written yet.
    page_bytes = sum(p.stat().st_size for p in [*out.iterdir(), *(out / "fonts").iterdir()] if p.is_file()) + (len(packs) + 1) * (SITE / "index.html").stat().st_size + 120_000
    for one, p in zip(listing, packs):
        folder = out / "packs" / one["tag"]
        sizes = [0] * (len(p["pack_words"]) + bool(p["lessons"]))
        for file in folder.rglob("*"):
            if file.is_file():
                sizes[p["pack_of"].get(file.relative_to(folder).as_posix(), 0)] += file.stat().st_size
        sizes[0] += page_bytes
        one["packs"] = [{"words": w, "bytes": b} for w, b in zip(p["pack_words"], sizes)] + ([{"lessons": p["lessons"], "bytes": sizes[-1]}] if p["lessons"] else [])
        known = LANGUAGES / one["tag"] / "coverage.json"
        if known.exists():  # shares of running words, from tools/count_coverage.py
            share = json.loads(known.read_text(encoding="utf-8"))
            if share["list"] != len(read_words(one["tag"])):
                sys.exit(f"{one['tag']}: the word list has changed. Run tools/count_coverage.py again.")
            for i, size in enumerate((1000, 3500, 10_000, 20_000, 30_000), 1):
                if i < len(p["pack_words"]):
                    one["packs"][i]["cover"] = [round(100 * share[k]["covered"][str(size)]) for k in ("children", "subtitles", "books" if "books" in share else "old_books")]
    base = json.loads((LANGUAGES / FIRST / "ui.json").read_text(encoding="utf-8"))["strings"]
    dump(out / "strings.json", base)  # English texts, for a language that was saved before the page had them
    data = json.dumps(listing, ensure_ascii=False).replace("<", "\\u003c")
    page = (SITE / "index.html").read_text(encoding="utf-8")
    drawing = (SITE / "pictures" / f"{HEAR_PICTURE}.svg").read_text(encoding="utf-8")
    page = page.replace("<!--HEAR-->", '<svg viewBox="0 0 24 24" aria-hidden="true">' + drawing[drawing.index("<path"):].strip())
    page = page.replace("<!--LANGUAGES-->", f'<script type="application/json" id="languages" data-texts="{len(base)}">{data}</script>')
    (out / "index.html").write_text(page.replace("<!--BASE-->\n", ""), encoding="utf-8")
    for p in packs:
        (out / p["folder"]).mkdir()
        (out / p["folder"] / "index.html").write_text(
            landing(page, p).replace('href="app.webmanifest"', f'href="{p["folder"]}/app.webmanifest"'), encoding="utf-8")
        # On a home screen, the Reader opens in the language it was added from.
        about = json.loads((SITE / "app.webmanifest").read_text(encoding="utf-8")) | {"scope": "../"}
        for icon in about["icons"]:
            icon["src"] = "../" + icon["src"]
        dump(out / p["folder"] / "app.webmanifest", about)
    (out / "licenses.html").write_text(licences(packs), encoding="utf-8")
    (out / "404.html").write_text(not_found(listing), encoding="utf-8")
    # For hosts that read this file (Cloudflare Pages): lets the voice for typed text use several cores.
    (out / "_headers").write_text("/*\n  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: require-corp\n"
                                  "  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n"
                                  # An unlisted preview, for now: search engines are asked to skip it.
                                  "  X-Robots-Tag: noindex, nofollow\n"
                                  # The page's own rules do not cover the voice's thread, so it gets them here. The same as in offline.js.
                                  + "".join(f"{p}\n  Content-Security-Policy: default-src 'none'; connect-src 'self'; script-src 'self' 'wasm-unsafe-eval'\n" for p in ("/voice/*", "/sw.js")), encoding="utf-8")
    # Near misses. Temporary (302), so that browsers forget them once there is a page to choose an English.
    if any(p["folder"] == "en-us" for p in packs):
        (out / "_redirects").write_text("".join(f"/{near}{end} /en-us/ 302\n" for near in ("en", "en-en") for end in ("", "/")), encoding="utf-8")
    (out / "licenses").mkdir()
    shutil.copyfile(ROOT / "resources/vocaltractlab/LICENSE-GPL-3.0.txt", out / "licenses/GPL-3.0.txt")
    for name in ("CMUdict.txt", "Apache-2.0.txt", "ONNX-Runtime-MIT.txt", "Atkinson-OFL-1.1.txt", "GNM-Apache-2.0.txt"):
        shutil.copyfile(SITE / "licenses" / name, out / "licenses" / name)
    shared = [p for p in sorted(out.rglob("*")) if p.is_file() and p.relative_to(out).parts[0] not in ("packs", "voice") and p.name not in ("sw.js", "_headers", "_redirects", "404.html")]  # hosts do not serve the _ files
    shared += [out / "voice" / n for n in ("letters.js", "spell.js")]  # the page reads letters.bin with them
    for one, p in zip(listing, packs):  # what "Save for offline" stores
        folder = out / "packs" / one["tag"]
        own = sorted(q for q in folder.rglob("*") if q.is_file())
        files = listed(out, shared + own, lambda name: p["pack_of"].get(name.removeprefix(f"packs/{one['tag']}/"), 0))
        text = [q for q in own if q.suffix == ".json" and (q.parent.name in ("words", "passages", "lessons") or q.name == "meanings.json")]
        page = [out / name for name in ("app.css", "marks.js", "app.js", "join.js", "pieces.js", "meanings.js", "lesson.js", "board.js", "maze.js", "bigword.js", "light.js", "help.js", "theme.js", "mouth.js", "mouth-shapes.json", "mouth3d.css", "mouth3d.js", "mouth3d-view.js", "mouth3d-head.json", "offline.js")] + [folder / "ui.json"]
        files["versions"] = {"words": version_of(one["tag"], "words", text, out), "sounds": version_of(one["tag"], "sounds", [q for q in own if q.suffix == ".bin"], out),
                             "page": version_of(one["tag"], "page", page, out)}
        dump(folder / "files.json", files)
        print(f"  {one['tag']}: {files['bytes'] / 1e6:.2f} MB to save, packs of {', '.join(str(round(x['bytes'] / 1e6, 2)) for x in one['packs'])} MB, {len(files['files'])} files")
    problems = check(out)
    if problems:
        print("\nNOT BUILT. Problems:", *problems, sep="\n  - ")
        shutil.rmtree(out)
        return 1
    if final.exists():
        shutil.rmtree(final)
    shutil.copytree(out, final)
    shutil.rmtree(out)
    size = sum(p.stat().st_size for p in final.rglob("*") if p.is_file())
    print(f"Built {final}: {size / 1e6:.1f} MB in {sum(p.is_file() for p in final.rglob('*'))} files. All checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
