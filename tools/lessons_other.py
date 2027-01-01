"""Lessons in languages where the same letters have other sounds in other words (casa, cinta), or where our own files say how every
spelling sounds. lessons.py calls add() when languages/<tag>/lessons/spellings/ exists. It holds
    sounds.json   every spelling the boards and ladders can build: p pieces, say the word that says it, real, twins, like
    words.json    every word of the texts: pieces
    labels.json   what the buttons of the games are called
The result has the form lessons.py makes, and board.js, maze.js and lesson.js read it with four more fields on a game: labels, shown,
sounds and device (no recordings yet: the device's voice says the real words)."""
from __future__ import annotations

import itertools
import json
import re
from collections import Counter
from pathlib import Path


def key(word: str) -> str:
    return word.lower().replace("’", "'")


def ipa(pieces: list) -> str:
    return "".join(p[1] for p in pieces).replace(" ", "")


def tokens(text: str) -> list[list]:
    """Parted at the plain space only: "— Oi!" and "« Milo ! »" are held together by a no-break space."""
    rows = []
    for raw in text.split(" "):
        inside = [i for i, c in enumerate(raw) if c.isalnum()]
        if inside:
            rows.append([raw[:inside[0]], raw[inside[0]:inside[-1] + 1], raw[inside[-1] + 1:], 0])
        elif rows:
            rows[-1][2] += " " + raw
    return rows


def pieces_in(spelling: dict, start: int, end: int) -> list:
    """The pieces of a spelling that lie on the tile from start to end."""
    found, at = [], 0
    for p in spelling["p"]:
        if start <= at and at + len(p[0]) <= end:
            found.append(p)
        at += len(p[0])
    return found


def letters_game(step: dict, spelled: dict, known: dict, labels: dict) -> dict:
    made = {"kind": step["kind"], "name": step["name"], "labels": labels}
    if step["kind"] == "ladder":
        rows = [w.split("-") for w in step["words"].split()]
        for a, b in zip(rows, rows[1:]):
            if sum(x != y for x, y in zip(a, b)) != 1:
                raise SystemExit(f"ladder: {''.join(a)} to {''.join(b)} is more than one change")
        cols = [list(dict.fromkeys(r[i] for r in rows)) for i in range(len(rows[0]))]
        made |= {"rungs": ["".join(r) for r in rows], "start": "".join(rows[0])}
    else:
        cols = [c.split() for c in step["cols"]]
        made |= {"start": step["start"], "offer": step["offer"]}
    built = {"".join(row): row for row in itertools.product(*cols)}
    made["cols"] = []
    for i, col in enumerate(cols):
        tiles = []
        for t in col:  # alone, a tile has the sound it has in most of the real words here
            some = [w for w, row in built.items() if row[i] == t]
            some = [w for w in some if w in step["real"]] or some[:1]
            said = [pieces_in(spelled[w], at := len("".join(built[w][:i])), at + len(t)) or [[t, ""]] for w in some]
            most = Counter(json.dumps([p[1] for p in s]) for s in said).most_common(1)[0][0]
            best = next(s for s in said if json.dumps([p[1] for p in s]) == most)
            tiles.append([t, best, ipa(best)])
        made["cols"].append(tiles)
    made |= {"real": step["real"], "shown": step.get("shown", {}),
             "sounds": {w: [spelled[w]["p"], ipa(spelled[w]["p"]), 1 if spelled[w].get("like") else 0] for w in built}}
    # A spelling is said by the one recorded word with the same sounds.
    made["says"] = {w: s for w in built if (s := spelled[w]["say"]) != w and s in known and "a" in known[s]["v"][0]}
    twins = []
    for w in step["real"]:
        same = sorted(x for x in [w, *spelled[w].get("twins", [])] if x in step["real"])
        if len(same) > 1 and same not in twins:
            twins.append(same)
    made["twins"] = twins
    if not any("a" in known.get(w, {"v": [{}]})["v"][0] for w in step["real"]):
        made["device"] = True
    return made


def build_lesson(out: Path, source: Path, tag: str, known: dict, sentence, read_audio, write_audio) -> dict:
    load = lambda name: json.loads((source.parent / "spellings" / f"{name}.json").read_text(encoding="utf-8"))
    lesson, spelled, texts, labels = json.loads(source.read_text(encoding="utf-8")), load("sounds"), load("words"), load("labels")
    steps, used, spoken = [], {"": [], "-board": [], "-maze": []}, {}
    for step in lesson["steps"]:
        made = {"kind": step["kind"], "name": step["name"]}
        if step["kind"] in ("board", "ladder"):
            made = letters_game(step, spelled, known, labels)
            used["-board"] += [*made["real"], *made["says"].values(), made["start"]]
        elif step["kind"] == "maze":
            first = step["mazes"][step["first"]]
            made |= {"first": step["first"], "mazes": step["mazes"], "labels": labels, "start": tokens(first["at"][first["start"]])[0][1], "art": {}}
            for name, alt in step["pictures"].items():
                drawing = (source.parent / "pictures" / f"{lesson['id']}-{plain(name)}.svg").read_text(encoding="utf-8")
                made["art"][name] = {"alt": alt, "svg": re.sub(r"<metadata>.*?</metadata>", "", drawing[drawing.index("<svg"):].split(">", 1)[1].rsplit("</svg>", 1)[0], flags=re.S).strip()}
            used["-maze"] += [t[1] for m in step["mazes"].values() for w in m["at"].values() for t in tokens(w)]
        elif "cards" in step:
            made["cards"] = step["cards"]
        elif "words" in step:
            made["words"] = tokens(step["words"])
        else:
            made["words"], made["sentences"] = [], []
            for n, paragraph in enumerate(step["text"]):
                rows = tokens(paragraph)
                for i, row in enumerate(rows):
                    if not i or any(c in rows[i - 1][2] for c in ".!?…") and not row[1][0].islower():
                        made["sentences"].append(len(made["words"]) + i)
                rows[-1].append(1 if n else 2)  # line breaks after it; the first line is the title
                made["words"] += rows
            for first in made["sentences"]:
                for pace in ("", "@0.7"):
                    for name in (f"lesson:{tag}:{lesson['id']}:{first}{pace}", f"lesson:{lesson['id']}:{first}{pace}"):
                        if sentence and (clip := sentence(name)):
                            spoken[f"{first}{pace}"] = clip
                            break
            made["spoken"] = all(str(first) in spoken for first in made["sentences"])
        used[""] += [w[1] for w in made.get("words", [])]
        if step["kind"] in ("words", "heart", "story"):
            made["labels"] = labels
        steps.append(made)
    entries, files, silent, sizes = {}, {}, [], {}
    for part, words in used.items():  # a word is in the first file that needs it
        clips, name = {}, f"l-{lesson['id']}{part}"
        for word in dict.fromkeys(map(key, words)):
            if word in entries:
                continue
            if word not in known:
                pieces = texts.get(word) or spelled.get(word, {}).get("p")
                if not pieces:
                    raise SystemExit(f"lesson {tag} {lesson['id']}: no sounds for {word}")
                entries[word] = {"v": [{"p": pieces}]}
                silent.append(word)
                continue
            entries[word] = {**known[word], "v": [{**v, "f": name} if "a" in v else v for v in known[word]["v"]]}
            for i, v in enumerate(known[word]["v"]):
                if "a" in v:
                    if v["a"] not in files:
                        files[v["a"]] = read_audio(out / f"audio/w{v['a']:03d}.bin")
                    clips[f"{word}~{i}"] = files[v["a"]][f"{word}~{i}"]
            if not any("a" in v for v in known[word]["v"]):
                silent.append(word)
        if clips:
            write_audio(out / f"audio/{name}.bin", clips)
            sizes[name] = (out / f"audio/{name}.bin").stat().st_size // 1000
    (out / "lessons").mkdir(exist_ok=True)
    (out / f"lessons/{lesson['id']}.json").write_text(json.dumps(
        {"id": lesson["id"], "labels": labels, "steps": steps, "entries": entries}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    whole = all(s.get("spoken", True) for s in steps)
    if spoken and whole:
        write_audio(out / f"audio/p-lesson-{lesson['id']}.bin", spoken)
    print(f"  lesson {tag} {lesson['id']}: {len(entries)} words, KB of sound {sizes}; sentences {'recorded' if spoken and whole else 'put together from words'}; without a recording: {len(silent)}")
    return {"id": lesson["id"], "label": lesson["label"]}


def plain(name: str) -> str:
    """The name of a file: without accents."""
    import unicodedata
    return unicodedata.normalize("NFD", name).encode("ascii", "ignore").decode()


def add(out: Path, folder: Path, sentence, read_audio, write_audio) -> list[dict]:
    known = {}
    for path in (out / "words").glob("*.json"):
        known |= json.loads(path.read_text(encoding="utf-8"))
    order = lambda p: json.loads(p.read_text(encoding="utf-8"))["order"]
    return [build_lesson(out, p, folder.parent.name, known, sentence, read_audio, write_audio) for p in sorted(folder.glob("*.json"), key=order)]
