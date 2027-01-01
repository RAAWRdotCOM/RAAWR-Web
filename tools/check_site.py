"""Check a built site before anyone can publish it.

    python web/tools/check_site.py [FOLDER]

1. Only expected files are present.
2. Nothing from the owner's personal dictionaries, review notes, feedback or
   mouth calibration is in it, and no paths or addresses from this computer.
3. The page asks for nothing outside its own folder.
4. Every file and recording a pack names exists, and every pack names its sources.

Personal files are read here only to compare. Their contents are never printed.
"""
from __future__ import annotations

import json
import re
import struct
import sys
from pathlib import Path

from common import DIST, ROOT, sounds_of, word_key

EXPECTED = re.compile(
    r"([a-z]{2,3}-(?:[a-z]{2}|419)/)?index\.html|(licenses|404)\.html|_(headers|redirects)|theme\.js|join\.js|(lesson|board|maze|bigword|light|help)\.js|pieces\.js|flag-[a-z]{2}\.svg|names\.bin|app\.(css|js)|mouth\.js|mouth-shapes\.json|mouth3d(-view)?\.js|mouth3d\.(css|png)|mouth3d-head\.json|icon\.svg|offline\.js|meanings\.js|marks\.js|voice/(worker|spell|letters|engine)\.js|voice/engine\.bin\.\d\d|strings\.json|voice/[A-Za-z-]+/((voice|files)\.json|(letters|model-\d)\.bin(\.\d\d)?)|sw\.js|([a-z]{2,3}-(?:[a-z]{2}|419)/)?app\.webmanifest|icon-(180|192|512)\.png|licenses/(GPL-3\.0|Apache-2\.0|CMUdict|ONNX-Runtime-MIT|Atkinson-OFL-1\.1|GNM-Apache-2\.0)\.txt|fonts/atkinson-latin(-ext)?-[47]00\.woff2|"
    r"packs/[A-Za-z0-9-]+/(letters\.bin|(pack|ui|files|meanings)\.json|words/\d+-\d{3}\.json|(passages|lessons)/[a-z0-9-]+\.json|audio/(sounds|say|beta|pieces|w\d{3,4}|[pl]-[a-z0-9-]+)\.bin)")
PERSONAL = ["data/dictionaries/*/user_dict_*.json", "data/dictionaries/user_dict_*.json", "data/feedback/**/*",
            "data/mouth_calibration/**/*", "data/evaluation/**/*review*", "data/reports/**/*review*", "user_data/**/*"]
PRIVATE_TEXT = re.compile(r"/Users/|/home/|file://|user_dict|user_data|[\w.+-]+@[\w-]+\.[a-z]{2,}", re.I)
# Optional: words that no page may hold, separated by spaces or lines, in private-words.txt at the top of the repository.
NAMES = Path(__file__).resolve().parents[1] / "private-words.txt"
PRIVATE_NAMES = re.compile("|".join(map(re.escape, NAMES.read_text(encoding="utf-8").split()))) if NAMES.exists() else None
PLACEHOLDER_LIMIT = 200
# Pronunciations corrected by hand from a public source that the app's dictionaries lack.
PUBLIC_SOURCE = {("en-US", "houses"): "WikiPron, eng_latn_us_broad: h a ʊ z ɪ z"}
APP_CODES = {"en-US": "en_US", "ne": "ne_NP", "es-419": "es_MX", "de": "de_DE", "fr-CA": "fr_FR", "fr": "fr_FR"}


def strings(value):
    if isinstance(value, dict):
        for k, v in value.items():
            yield str(k)
            yield from strings(v)
    elif isinstance(value, list):
        for v in value:
            yield from strings(v)
    elif isinstance(value, str):
        yield value


def entry_sounds(entry) -> str:
    entry = entry[0] if isinstance(entry, list) and entry else entry
    entry = entry.get("g2p_data", entry) if isinstance(entry, dict) else {}
    return "".join(sounds_of(" ".join(map(str, entry.get("phonemes", [])))))


def personal_problems(site: Path, packs: dict, texts: dict, root: Path) -> list[str]:
    problems, files = [], {p for pattern in PERSONAL for p in root.glob(pattern) if p.is_file()}
    long_strings: set[str] = set()
    for path in files:
        raw = path.read_bytes()
        if any(raw == p.read_bytes() for p in site.rglob("*") if p.is_file() and p.stat().st_size == len(raw)):
            problems.append(f"a personal file was copied into the site ({path.name})")
        try:
            content = json.loads(raw)
        except ValueError:
            continue
        # Notes, identifiers and dates. Short strings are ordinary words and sounds.
        long_strings |= {s for s in strings(content) if len(s) >= 16}
    public = "\n".join((root / p).read_text(encoding="utf-8") for p in
                       ("demo/web/common_words.txt", "resources/vocaltractlab/phoneme_features.json") if (root / p).exists())
    public += "\n".join(p.name for p in (root / "data/voices").glob("*.json"))
    for name, text in texts.items():
        if any(s in text and s not in public for s in long_strings):
            problems.append(f"{name} contains text found in a personal file")
    for tag, code in APP_CODES.items():
        path = root / f"data/dictionaries/{code}/user_dict_{code}.json"
        if tag not in packs or not path.exists():
            continue
        mine = json.loads(path.read_text(encoding="utf-8"))
        shared: dict[str, set[str]] = {}
        sources = [p for p in (root / f"data/dictionaries/{code}").glob("dict_*.json")]
        sources += [root / f"data/pronunciation_defaults/{code}.json"]
        for source in sources:
            if source.exists():
                content = json.loads(source.read_text(encoding="utf-8"))
                for part in [content] + [v for v in content.values() if isinstance(v, dict) and not isinstance(v.get("phonemes"), list)]:
                    for w in mine:
                        for k in (w, w.lower(), w.capitalize()):
                            if k in part:
                                shared.setdefault(word_key(w), set()).add(entry_sounds(part[k]))
        found = 0
        for word, entry in mine.items():
            if (tag, word_key(word)) in PUBLIC_SOURCE:
                continue
            here = packs[tag]["entries"].get(word_key(word))
            sounds = entry_sounds(entry)
            if here and sounds and any(
                    "".join(sounds_of(" ".join(p[1] for p in v.get("p", [])))) == sounds for v in here["v"]) \
                    and sounds not in shared.get(word_key(word), set()):
                found += 1
        if found:
            problems.append(f"{tag}: {found} pronunciations match only the personal dictionary")
    return problems


def check(site: Path, root: Path = ROOT) -> list[str]:
    problems, texts, packs = [], {}, {}
    for path in sorted(site.rglob("*")):
        if path.is_dir():
            continue
        name = path.relative_to(site).as_posix()
        if not EXPECTED.fullmatch(name):
            problems.append(f"unexpected file: {name}")
        raw = path.read_bytes()
        if re.search(r"\.bin\.\d\d$", name) or path.name == "letters.bin":  # a voice is cut into parts; only the first shows how it is packed
            if name.endswith(("letters.bin", ".00")) and raw[:2] != b"\x1f\x8b" or path.stat().st_size > 25 * 1024 * 1024:
                problems.append(f"{name}: not a packed part, or too large for the host")
        elif path.suffix == ".bin":
            size = struct.unpack(">I", raw[:4])[0]
            texts[name] = raw[4:4 + size].decode("utf-8")
            if b"ID3" in raw[4 + size:4 + size + 3]:
                problems.append(f"{name}: recordings carry tags")
        elif path.suffix == ".woff2":
            if raw[:4] != b"wOF2":
                problems.append(f"{name}: not a font")
        elif path.suffix == ".png":
            if re.search(rb"(tEXt|iTXt|zTXt|eXIf)", raw):
                problems.append(f"{name}: the picture carries text or camera data")
        else:
            texts[name] = raw.decode("utf-8")
    texts.pop("voice/engine.js", None)  # ONNX Runtime, unchanged: it holds addresses of its makers, and loads nothing from them
    for name, text in texts.items():
        if not name.startswith("licenses/") and (hit := PRIVATE_TEXT.search(text)):
            problems.append(f"{name}: looks private: {hit.group()[:12]}…")
        if PRIVATE_NAMES and name.endswith((".css", ".js", ".html")) and PRIVATE_NAMES.search(text):
            problems.append(f"{name}: holds a name from private-words.txt")
        if re.search(r"google-analytics|gtag\(|sendBeacon", text):
            problems.append(f"{name}: mentions tracking")
        if name.endswith((".html", ".css", ".js", ".svg")):
            bare = re.sub(r'<a href="https?://[^"]*"|xmlns="[^"]*"|\'http://www\.w3\.org/2000/svg\'', "", text)
            if re.search(r"(https?:)?//[a-z0-9-]+\.[a-z]", bare, re.I):
                problems.append(f"{name}: refers to another site")
    if "GNU GENERAL PUBLIC LICENSE" not in texts.get("licenses/GPL-3.0.txt", ""):
        problems.append("the GPL text is missing")
    for name in [n for n in texts if n.endswith("pack.json")]:
        folder, pack = name[:-len("pack.json")], json.loads(texts[name])
        entries, clips = {}, {}
        for other, text in texts.items():
            if other.startswith(folder + "words/"):
                entries |= json.loads(text)
            if other.startswith(folder + "audio/"):
                clips[other[len(folder + "audio/"):-4]] = json.loads(text)
        packs[pack["tag"]] = {"entries": entries}
        if len(entries) != pack["counts"]["words"]:
            problems.append(f"{pack['tag']}: word count differs")
        if "placeholder" in pack["status"] and len(entries) > PLACEHOLDER_LIMIT:
            problems.append(f"{pack['tag']}: a placeholder with {len(entries)} words; draft lists must not ship")
        if not pack["credits"] or any(not c.get("licence") for c in pack["credits"] + ([pack["voice"]] if pack["voice"] else [])):
            problems.append(f"{pack['tag']}: a source has no licence")
        for key, entry in entries.items():
            for i, v in enumerate(entry["v"]):
                if "a" in v and f"{key}~{i}" not in clips.get(f"w{v['a']:03d}", {}):
                    problems.append(f"{pack['tag']}: no recording behind {key}")
        if pack.get("says") and not clips.get("say"):
            problems.append(f"{pack['tag']}: the spoken menu is missing")
        if pack.get("sounds") and not clips.get("sounds"):
            problems.append(f"{pack['tag']}: the single sounds are missing")
        if pack.get("pieces") and not clips.get("pieces"):
            problems.append(f"{pack['tag']}: the pieces for words without a recording are missing")
        for one in pack.get("lessons", []):
            lesson = json.loads(texts.get(f"{folder}lessons/{one['id']}.json", "null"))
            if not lesson:
                problems.append(f"{pack['tag']}: lesson {one['id']} is missing")
            elif any("f" in v and f"{k}~{i}" not in clips.get(v["f"], {}) for k, e in lesson["entries"].items() for i, v in enumerate(e["v"])):
                problems.append(f"{pack['tag']}: a word of lesson {one['id']} has no recording")
        for p in pack["passages"]:
            passage = json.loads(texts.get(f"{folder}passages/{p['id']}.json", "null"))
            if not passage:
                problems.append(f"{pack['tag']}: passage {p['id']} is missing")
            elif any(str(n) not in clips.get(f"p-{p['id']}", {}) for n in passage["sentences"]):
                problems.append(f"{pack['tag']}: a sentence of {p['id']} has no recording")
    return problems + personal_problems(site, packs, texts, root)


if __name__ == "__main__":
    found = check(Path(sys.argv[1]) if len(sys.argv) > 1 else DIST)
    print(*(["Problems:"] + found if found else ["No problems found."]), sep="\n  - ")
    sys.exit(bool(found))
