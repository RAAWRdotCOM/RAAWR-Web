"""Adds the lessons in languages/<tag>/lessons/*.json to a built pack. One JSON file is one lesson.

build.py calls add_lessons() at the end of build_language(). By hand, on a built site:
    python3 tools/lessons.py SITE/packs/en-US languages/en-US/lessons

A lesson becomes lessons/<id>.json and audio/l-<id>.bin, which holds every word of it: one small download, and
nothing is loaded before somebody asks for a sound. Words come from the pack's own recordings, so a new voice
needs only a new build. A word that is in no word list yet has its recording in lessons/temporary/<word>.mp3.
The words of the board and the ladder are in audio/l-<id>-board.bin and those of the maze in audio/l-<id>-maze.bin,
so nobody loads them who does not play.
"""
from __future__ import annotations

import itertools
import json
import re
import struct
import sys
from pathlib import Path

import lessons_other


# The tiles of the board and the ladder: letters -> (sound, what the voice reads, mark).
CONSONANTS = {**{c: (c, c, "") for c in "bdfhklmnpstvwz"}, "c": ("k", "k", ""), "g": ("ɡ", "ɡ", ""), "j": ("d͡ʒ", "dʒ", ""), "r": ("ɹ", "ɹ", ""), "y": ("j", "j", ""),
              "x": ("k s", "ks", ""), "ck": ("k", "k", "d"), "ff": ("f", "f", ""), "ll": ("l", "l", ""), "ss": ("s", "s", ""), "zz": ("z", "z", ""), "gg": ("ɡ", "ɡ", ""),
              "sh": ("ʃ", "ʃ", "d"), "th": ("θ", "θ", "d"), "ch": ("t͡ʃ", "tʃ", "d")}
VOWELS = {"a": ("æ", "æ"), "e": ("ɛ", "ɛ"), "i": ("ɪ", "ɪ"), "o": ("ɑ", "ɑː"), "u": ("ʌ", "ʌ")}


# Later lessons have tiles of several letters ("str", "ight", "ake") or a whole beat ("sun"). parts() reads them from left to right,
# the longest spelling first. spelling -> [letters, sound] pairs; a silent letter has no sound.
SPELLINGS = {
    "tch": "t: ch:t͡ʃ", "dge": "dg:d͡ʒ e:", "igh": "i:a ɪ gh:", "air": "a:ɛ i: r:ɹ", "are": "a:ɛ r:ɹ e:", "ear": "e:ɪ a: r:ɹ", "ire": "i:a ɪ r:ɹ e:", "all": "a:ɔ ll:l", "alk": "al:ɔ k:k",
    "tion": "ti:ʃ o:ə n:n", "ture": "tu:t͡ʃ r:ɚ e:", "able": "a:ə b:b l:ə l e:", "ch": "ch:t͡ʃ", "sh": "sh:ʃ", "th": "th:θ", "ph": "ph:f", "wh": "w:w h:", "ck": "ck:k", "ng": "ng:ŋ", "nk": "n:ŋ k:k", "qu": "q:k u:w",
    "ble": "b:b l:ə l e:", "gn": "gn:n", "kn": "kn:n", "wr": "w: r:ɹ", "mb": "mb:m", "le": "l:ə l e:", "ee": "e:i e:", "ea": "e:i a:", "ai": "ai:e ɪ", "ay": "ay:e ɪ", "oa": "o:o ʊ a:", "oe": "o:o ʊ e:", "ow": "ow:a ʊ", "ou": "ou:a ʊ", "oi": "oi:ɔ ɪ", "oy": "oy:ɔ ɪ",
    "oo": "oo:u", "ew": "ew:u", "ue": "u:u e:", "ui": "u:u i:", "ie": "i:a ɪ e:", "au": "au:ɔ", "aw": "a:ɔ w:", "ar": "a:ɑ r:ɹ", "or": "o:ɔ r:ɹ", "er": "er:ɝ", "ir": "ir:ɝ", "ur": "ur:ɝ",
    **{c * 2: f"{c * 2}:{CONSONANTS[c][0]}" for c in "bdfglmnprstz"}, **{c: f"{c}:{x[0]}" for c, x in CONSONANTS.items() if len(c) == 1}, **{v: f"{v}:{x[0]}" for v, x in VOWELS.items()}}
LONG = {"a": "e ɪ", "e": "i", "i": "a ɪ", "o": "o ʊ", "u": "j u", "y": "a ɪ"}
MARKS = {"æ": "s", "ɛ": "s", "ɪ": "s", "ɑ": "s", "ʌ": "s", "ʊ": "s", "ɔ": "s", "e ɪ": "l", "i": "l", "a ɪ": "l", "o ʊ": "l", "u": "l", "j u": "l", "ə": "e", "ɚ": "e", "ɝ": "e", "ʃ": "d", "θ": "d", "ŋ": "d", "t͡ʃ": "d"}
READ = {"ɑ": "ɑː", "ɔ": "ɔː", "i": "iː", "u": "uː", "j u": "juː", "ɝ": "ɜː", "o ʊ": "oʊ", "ɔ ɪ": "ɔɪ", "t͡ʃ": "tʃ", "d͡ʒ": "dʒ"}  # what the voice reads
SAYS = re.compile("[æɛɪɑʌʊɔeaoiuəɚɝ]")


def parts(code: str) -> list:
    """The tile of a code. Letters alone have their usual sound, and a vowel, a consonant and e at the end make a long vowel ("ake", "ice").
    a_ is a long vowel, ow=o ʊ (written ow=oʊ) another sound, a dot parts what belongs apart, and ' begins the strong beat."""
    letters, voice, strong, code = [], "", code[0] == "'", code.lstrip("'")
    for part in code.split("."):
        part, _, said = part.partition("=")
        if said or _:
            found = [[part, re.sub(r"(?<=[eaoj])(?=[ɪʊu])|(?<=ɔ)(?=ɪ)|(?<=k)(?=s)|(?<=ɪ)(?=z)", " ", said)]]
        else:
            found, at = [], 0
            while at < len(part):
                magic = re.fullmatch(r"([aeiou])([bcdfgklmnpstvz])e", part[at:])
                if magic:
                    found += [[magic[1], LONG[magic[1]]], [magic[2], {"c": "s", "g": "d͡ʒ"}.get(magic[2]) or CONSONANTS[magic[2]][0]], ["e", ""]]
                    break
                if part[at + 1:at + 2] == "_":
                    found.append([part[at], LONG[part[at]]])
                    at += 2
                    continue
                n = next((n for n in (4, 3, 2, 1) if part[at:at + n] in SPELLINGS and len(part[at:at + n]) == n), 0)
                if part[at] == "y" and (at or part == "y"):
                    found.append(["y", "i"])
                    at += 1
                    continue
                if not n:
                    raise SystemExit(f"{code}: no sound for {part[at:]}")
                found += [x.split(":") for x in re.findall(r"\S+:(?:[^\s:]+(?: [ɪʊuəl](?=\s|$))?)?", SPELLINGS[part[at:at + n]])]
                at += n
        letters += found
    for p in letters:
        x = "i" if p[1] == "i" and p[0] in ("y", "ey", "ie") else READ.get(p[1], p[1].replace(" ", ""))
        if strong and SAYS.match(p[1]) or strong and p[1] == "j u":
            x, strong = "ˈ" + x, False
        voice += x
    return ["".join(p[0] for p in letters), [[p[0], p[1], MARKS[p[1]]] if p[1] in MARKS else [p[0], p[1]] for p in letters], voice]


def tile(letters: str) -> list:
    if letters not in VOWELS and letters not in CONSONANTS and letters not in ("tch", "wh"):
        return parts(letters)
    if letters in VOWELS:
        return [letters, [[letters, VOWELS[letters][0], "s"]], VOWELS[letters][1]]
    silent, sounding = {"tch": ("t", "ch")}.get(letters, ("", letters))
    if letters == "wh":
        return [letters, [["w", "w"], ["h", ""]], "w"]
    sound, voice, mark = CONSONANTS[sounding]
    return [letters, ([[silent, ""]] if silent else []) + [[sounding, sound, mark] if mark else [sounding, sound]], voice]


# Words with two pronunciations: the one that is meant in every lesson. A lesson can name others in "readings".
READINGS = {"job": "d͡ʒɑb", "won": "wʌn"}


def reading(word: str, entry: dict, lesson: dict, tiles: str = "") -> int:
    """Which pronunciation of a listed word is meant: the named one, or on a board the one its tiles make (mate, not the tea), or the first."""
    all_of_it = ["".join(p[1] for p in v.get("p", [])).replace(" ", "") for v in entry["v"]]
    named = {**READINGS, **lesson.get("readings", {})}.get(word)
    if named and len(all_of_it) > 1:
        return all_of_it.index(named)
    return all_of_it.index(tiles) if tiles in all_of_it else 0


def only(entry: dict, n: int) -> dict:
    return {**entry, "v": [entry["v"][n]]}


def three(word: str) -> list[str]:
    """chip -> ch i p"""
    found = re.fullmatch(r"([^aeiou]+)([aeiou])([^aeiou]+)", word)
    if not found:
        raise SystemExit(f"{word} does not fit on three tiles")
    return list(found.groups())


def letters_game(step: dict, known: dict, new: dict, lesson: dict) -> dict:
    """The board has its letters in the file. The ladder has its words there, and its letters are those of the words."""
    made = {k: step[k] for k in ("kind", "name")}
    if step["kind"] == "ladder":
        made["rungs"] = step["words"].split()
        rows = [w.split("-") if "-" in w else three(w) for w in made["rungs"]]  # "str-aw" says where its tiles part
        for a, b in zip(rows, rows[1:]):
            if sum(x != y for x, y in zip(a, b)) != 1:
                raise SystemExit(f"ladder: {''.join(a)} to {''.join(b)} is more than one change")
        extra = [x.split() for x in step.get("extra", ["", "", ""])]  # letters that are never right, so there is a choice in every row
        cols = [list(dict.fromkeys([r[i] for r in rows] + extra[i])) for i in range(len(rows[0]))]
        made["rungs"] = ["".join(tile(x)[0] for x in row) for row in rows]
        made["start"] = made["rungs"][0]
    else:
        cols, made["start"] = [c.split() for c in step.get("cols") or (step["first"], step["vowels"], step["last"])], step["start"]
    made["cols"] = [[tile(x) for x in col] for col in cols]
    if "beats" in step:
        made["beats"] = step["beats"]  # after which tiles a beat ends: sun|set
    # Every spelling can be built, also names and rude words: they exist and are spoken like the rest. "quiet" are those we never bring up ourselves.
    built = combos(made)
    made["real"] = sorted(w for w in built if w in known or w in new or w in step.get("also", "").split())
    made["v"] = {w: n for w in made["real"] if w in known and (n := reading(w, known[w], lesson, "".join(p[1] for p in built[w]["p"]).replace(" ", "")))}
    if step["kind"] == "board":  # what the cube may offer: recorded words that sound the way their letters do here ("son" and "wash" don't)
        same = lambda w: sounds(only(known[w], made["v"].get(w, 0))).replace("ð", "θ") == sounds({"v": [built[w]]})
        made["offer"] = [w for w in made["real"] if w in known and "a" in known[w]["v"][0] and (step.get("loose") or same(w)) and w not in step.get("quiet", "").split()]
    return made


def combos(made: dict) -> dict[str, dict]:
    """Every spelling of a board or ladder -> its letters and what the voice reads. board.js does the same."""
    out = {}
    for row in itertools.product(*made["cols"]):
        voice = "".join(t[2] for t in row)
        out.setdefault("".join(t[0] for t in row), {"p": [p for t in row for p in t[1]], "s": voice if "ˈ" in voice else f"{row[0][2]}ˈ{''.join(t[2] for t in row[1:])}"}
                       | ({"b": [sum(len(t[0]) for t in row[:i + 1]) for i in made["beats"]]} if "beats" in made else {}))
    return out


def big_word(word: str, code: str) -> dict:
    """The parts of a long word, and what they grow into one by one: rab, bit, rabbit."""
    rows = [parts(x) for x in code.split("|")]
    if "".join(r[0] for r in rows) != word:
        raise SystemExit(f"big word: {code} does not spell {word}")

    def entry(some: list) -> dict:
        voice = "".join(r[2] for r in some)
        ends = list(itertools.accumulate(len(r[0]) for r in some))[:-1]
        return {"w": "".join(r[0] for r in some), "p": [p for r in some for p in r[1]],
                "s": voice if "ˈ" in voice else SAYS.sub(lambda m: "ˈ" + m[0], voice, count=1)} | ({"b": ends} if ends else {})
    return {"w": word, "parts": [entry([r]) for r in rows], "grows": [entry(rows[:n]) for n in range(2, len(rows))]}


def tokens(text: str) -> list[list]:
    rows = []
    for raw in text.split():
        inside = [i for i, c in enumerate(raw) if c.isalnum()]
        if inside:
            rows.append([raw[:inside[0]], raw[inside[0]:inside[-1] + 1], raw[inside[-1] + 1:], 0])
    return rows


def read_audio(path: Path) -> dict:
    raw = path.read_bytes()
    start = 4 + struct.unpack(">I", raw[:4])[0]
    index = json.loads(raw[4:start])
    return {k: (raw[start + v[0]:start + v[0] + v[1]], *v[2:]) for k, v in index.items()}


def write_audio(path: Path, clips: dict) -> None:
    index, at = {}, 0
    for name, (data, *rest) in clips.items():
        index[name] = [at, len(data), *(x for x in rest if x is not None)]
        at += len(data)
    head = json.dumps(index, ensure_ascii=False, separators=(",", ":")).encode()
    path.write_bytes(struct.pack(">I", len(head)) + head + b"".join(c[0] for c in clips.values()))


def sounds(entry: dict) -> str:
    return " ".join(p[1] for p in entry["v"][0]["p"] if p[1])


def same_sounds(out: Path, folder: Path) -> dict[str, tuple]:
    """The sounds of every spelling of all boards and ladders -> the one recorded word that says them, often the word itself, and its pieces.
    Spellings that sound alike must not sound different, or they teach a rule that is none ("pach" and "patch").
    The recorded word is, in this order: one whose letters say their usual sounds, one of the boards, a common one."""
    known, built, new, small = {}, {}, {}, []
    for path in (out / "words").glob("*.json"):
        known |= json.loads(path.read_text(encoding="utf-8"))
    for path in sorted(folder.glob("*.json"), key=lambda p: json.loads(p.read_text(encoding="utf-8"))["order"]):
        lesson = json.loads(path.read_text(encoding="utf-8"))
        new |= {w: {"v": [e]} for w, e in lesson["new_words"].items()}
        for step in lesson["steps"]:
            if step["kind"] in ("board", "ladder"):
                for w, e in combos(letters_game(step, known, lesson["new_words"], lesson)).items():
                    built.setdefault(w, []).append({"v": [e]})
            elif step["kind"] == "big":
                small += [{"v": [e]} for w, c in step["words"].items() for x in [big_word(w, c)] for e in x["parts"] + x["grows"]]
    of = lambda w: [only(known[w], n) for n in range(len(known[w]["v"]))] if w in known else [new[w]] if w in new else built[w]  # a made-up word can have other sounds in another lesson
    recorded = {w: e["v"][0]["a"] for w, e in known.items() if "a" in e["v"][0]} | {w: 9999 for w in built if w not in known and (folder / "temporary" / f"{w}.mp3").exists()}
    groups = {}
    for w in recorded:
        groups.setdefault(sounds(of(w)[0]), []).append(w)
    usual = lambda w: re.fullmatch(r"[^aeiou]+[aeiou][^aeiou]+", w) and w in built and sounds(of(w)[0]) == sounds(built[w][0])
    best = {s: min(ws, key=lambda w: (not usual(w), w not in built, recorded[w], w)) for s, ws in groups.items()}
    return {s: (best[s], of(best[s])[0]["v"][0]) for some in [*(of(w) for w in sorted(built)), small] for e in some if (s := sounds(e)) in best}


def build_lesson(out: Path, source: Path, sentence=None, alike: dict | None = None) -> dict:
    """sentence(name) gives (mp3, times, starts) for a recorded sentence such as "lesson:ch:8", or None."""
    lesson = json.loads(source.read_text(encoding="utf-8"))
    known = {}
    for path in (out / "words").glob("*.json"):
        known |= json.loads(path.read_text(encoding="utf-8"))
    steps, used, spoken, own = [], {"": [], "-board": [], "-maze": [], "-big": []}, {}, {}
    listed, clip_names = source.parent / "temporary" / "big.json", {}
    own_clips = json.loads(listed.read_text(encoding="utf-8")) if listed.exists() else {}  # part of a big word -> what the voice read
    for step in lesson["steps"]:
        made = {"kind": step["kind"], "name": step["name"]}
        if step["kind"] in ("board", "ladder"):
            made = letters_game(step, known, lesson["new_words"], lesson)
            made["says"] = {}
            for w, e in combos(made).items():
                said, pieces = (alike or {}).get(sounds(only(known[w], made["v"].get(w, 0)) if w in known else {"v": [lesson["new_words"].get(w) or e]}), (None, None))
                if said and (said != w or w not in made["real"]):
                    made["says"][w] = said
                    own.setdefault(said, pieces)
            own = combos(made) | own
            # Real words that sound the same (sail, sale): the two arrows go from one to the next. "quiet" ones are left out.
            twins = {}
            for w in made["real"]:
                if w not in step.get("quiet", "").split():
                    twins.setdefault(sounds(only(known[w], made["v"].get(w, 0)) if w in known else {"v": [lesson["new_words"].get(w) or combos(made)[w]]}), []).append(w)
            made["twins"] = [ws for ws in twins.values() if len(ws) > 1]
            used["-board"] += made["real"] + list(made["says"].values())
        elif step["kind"] == "maze":
            made |= {k: step[k] for k in ("first", "mazes")}
            first = made["mazes"][made["first"]]
            made["start"] = tokens(first["at"][first["start"]])[0][1]
            made["art"] = {name: {"alt": alt, "svg": re.sub(r"<metadata>.*?</metadata>", "", (source.parent / "pictures" / f"{lesson['id']}-{name}.svg").read_text(encoding="utf-8").split(">", 1)[1].rsplit("</svg>", 1)[0], flags=re.S).strip()}
                           for name, alt in step.get("pictures", {}).items()}
            used["-maze"] += [t[1].lower() for m in made["mazes"].values() for w in m["at"].values() for t in tokens(w)]
            made["v"] = {w: n for w in used["-maze"] if w in known and (n := reading(w, known[w], lesson))}
        elif step["kind"] == "big":
            made["words"] = []
            for w, code in step["words"].items():
                big = big_word(w, code)
                for e in big["parts"] + big["grows"]:
                    said, pieces = (alike or {}).get(sounds({"v": [e]}), (None, None))
                    if said:
                        e["like"] = said
                        own.setdefault(said, pieces)
                        used["-big"].append(said)
                    elif own_clips.get(e["w"]) == e["s"]:  # a part with a recording of its own; the key is the one bigword.js gives it
                        key = f"#g{e['w']}{''.join(p[1] for p in e['p'])}"
                        own[key], clip_names[key] = {k: e[k] for k in "psb" if k in e}, f"big-{e['w']}"
                        used["-big"].append(key)
                big["art"] = {"alt": step["pictures"][w], "svg": (source.parent / "pictures" / f"big-{w}.svg").read_text(encoding="utf-8").split(">", 1)[1].rsplit("</svg>", 1)[0].strip()}
                made["words"].append(big)
                used["-big"].append(w)
            first = made["words"][0]["parts"][0]
            made["start"] = first["w"]
            own.setdefault(first["w"], {k: first[k] for k in "ps"})
            used["-big"].append(first["w"])
        elif "cards" in step:
            made["cards"] = step["cards"]
        elif "words" in step:
            made["words"] = tokens(step["words"])
        else:
            made["words"], made["sentences"] = [], []
            for n, paragraph in enumerate(step["text"]):
                rows = tokens(paragraph)
                for i, row in enumerate(rows):
                    # A new sentence: the start of a paragraph, or a capital after a full stop.
                    if not i or any(c in rows[i - 1][2] for c in ".!?") and not row[1][0].islower():
                        made["sentences"].append(len(made["words"]) + i)
                rows[-1].append(2 if not n else 1)  # line breaks after it; the first line is the title
                made["words"] += rows
            clips = {}
            for first in made["sentences"]:
                for pace in ("", "@0.7"):
                    if sentence and (clip := sentence(f"lesson:{lesson['id']}:{first}{pace}")):
                        clips[f"{first}{pace}"] = clip
            made["spoken"] = all(str(first) in clips for first in made["sentences"])
            if made["spoken"]:
                spoken = clips
        if step["kind"] != "big":
            for w in made.get("words", []):
                if w[1].lower() in known:
                    w[3] = reading(w[1].lower(), known[w[1].lower()], lesson)
        used[""] += [w[1].lower() for w in made.get("words", []) if step["kind"] != "big"]
        steps.append(made)
    entries, files, temporary, sizes = {}, {}, [], {}
    for part, words in used.items():  # a word is in the first file that needs it
        clips, name = {}, f"l-{lesson['id']}{part}"
        for word in dict.fromkeys(words):
            if word in entries:
                continue
            entry = known.get(word)
            if entry:
                entries[word] = {**entry, "v": [{**v, "f": name} if "a" in v else v for v in entry["v"]]}
                for i, v in enumerate(entry["v"]):
                    if "a" in v:
                        if v["a"] not in files:
                            files[v["a"]] = read_audio(out / f"audio/w{v['a']:03d}.bin")
                        clips[f"{word}~{i}"] = files[v["a"]][f"{word}~{i}"]
                continue
            if word not in lesson["new_words"] and part not in ("-board", "-big"):
                raise SystemExit(f"lesson {lesson['id']}: {word} is in no word list. Add its pieces to new_words.")
            entries[word] = {"v": [dict(lesson["new_words"].get(word) or own[word])]}
            clip = source.parent / "temporary" / f"{clip_names.get(word, word)}.mp3"
            if clip.exists():
                clips[f"{word}~0"] = (clip.read_bytes(), json.loads(clip.with_suffix(".json").read_text(encoding="utf-8")))
                entries[word]["v"][0] |= {"a": 0, "f": name}
            if word not in clip_names:
                temporary.append(word)
        if clips:
            write_audio(out / f"audio/{name}.bin", clips)
            sizes[name] = (out / f"audio/{name}.bin").stat().st_size // 1000
    (out / "lessons").mkdir(exist_ok=True)
    (out / f"lessons/{lesson['id']}.json").write_text(json.dumps(
        {"id": lesson["id"], "steps": steps, "entries": entries}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    if spoken:
        write_audio(out / f"audio/p-lesson-{lesson['id']}.bin", spoken)
    print(f"  lesson {lesson['id']}: {len(entries)} words, KB of sound {sizes}; "
          f"sentences {'recorded' if spoken else 'put together from words'}; not in the word list: {' '.join(temporary) or 'none'}")
    return {"id": lesson["id"], "label": lesson["label"]}


def finished(out: Path, source: Path, known: dict, sentence=None) -> dict:
    """A lesson that was written and checked elsewhere, with all its pieces. Here it only gets its sounds: the words of the cards and the story
    in one file, those of the board and the ladder in another, those of the maze in a third."""
    lesson = json.loads(source.read_text(encoding="utf-8"))
    name, entries, files = lesson["id"], lesson["entries"], {}
    used, spoken = {"": [], "-board": [], "-maze": []}, {}
    for step in lesson["steps"]:
        if step["kind"] in ("board", "ladder"):
            used["-board"] += step["real"]
        elif step["kind"] == "maze":
            used["-maze"] += [t[1].lower() for m in step["mazes"].values() for w in m["at"].values() for t in tokens(w)]
        else:
            used[""] += [w[1].lower() for w in step.get("words", [])]
        if step["kind"] == "story":
            spoken = {str(n): clip for n in step["sentences"] if sentence and (clip := sentence(f"lesson:{name}:{n}"))}
            step["spoken"] = len(spoken) == len(step["sentences"])
        step.pop("pictures_wanted", None)
    done = set()
    for part, words in used.items():
        clips = {}
        for word in dict.fromkeys(words):
            if word in done or word not in entries:
                continue
            done.add(word)
            for i, v in enumerate(entries[word]["v"]):
                own = known.get(word, {"v": []})["v"]
                if i < len(own) and "a" in own[i] and own[i]["p"] == v["p"]:
                    if own[i]["a"] not in files:
                        files[own[i]["a"]] = read_audio(out / f"audio/w{own[i]['a']:03d}.bin")
                    clips[f"{word}~{i}"] = files[own[i]["a"]][f"{word}~{i}"]
                    v |= {"a": own[i]["a"], "f": f"l-{name}{part}"}
        if clips:
            write_audio(out / f"audio/l-{name}{part}.bin", clips)
    (out / "lessons").mkdir(exist_ok=True)
    (out / f"lessons/{name}.json").write_text(json.dumps({k: v for k, v in lesson.items() if k not in ("order", "label")}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    if spoken and all(s.get("spoken", True) for s in lesson["steps"]):
        write_audio(out / f"audio/p-lesson-{name}.bin", spoken)
    silent = sorted(w for w in done if "a" not in entries[w]["v"][0])
    print(f"  lesson {name}: {len(entries)} words; without a recording: {' '.join(silent) or 'none'}")
    return {"id": name, "label": lesson["label"]}


def add_lessons(out: Path, folder: Path, sentence=None) -> None:
    if (folder / "finished").is_dir():
        known = {}
        for path in (out / "words").glob("*.json"):
            known |= json.loads(path.read_text(encoding="utf-8"))
        ordered = sorted((folder / "finished").glob("*.json"), key=lambda p: json.loads(p.read_text(encoding="utf-8"))["order"])
        listed = [finished(out, path, known, sentence) for path in ordered]
        pack = json.loads((out / "pack.json").read_text(encoding="utf-8"))
        (out / "pack.json").write_text(json.dumps(pack | {"lessons": listed}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        return
    if (folder / "spellings").is_dir():  # a language whose own files say how every spelling sounds
        listed = lessons_other.add(out, folder, sentence, read_audio, write_audio)
        pack = json.loads((out / "pack.json").read_text(encoding="utf-8"))
        (out / "pack.json").write_text(json.dumps(pack | {"lessons": listed}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        return
    alike = same_sounds(out, folder) if folder.is_dir() else {}
    if alike:
        print(f"  boards: {len(alike)} sound patterns are said by a recorded word")
    listed = [build_lesson(out, path, sentence, alike) for path in sorted(folder.glob("*.json"), key=lambda p: json.loads(p.read_text(encoding="utf-8"))["order"])] if folder.is_dir() else []
    if listed:
        pack = json.loads((out / "pack.json").read_text(encoding="utf-8"))
        (out / "pack.json").write_text(json.dumps(pack | {"lessons": listed}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def short(word: str) -> int:  # site/board.js does the same
    n = 7
    for c in word:
        n = (n * 31 + ord(c)) % 16777213
    return n


def no_tiles(out: Path, listed: Path) -> None:
    """Optional: a list of words, by language, that can be built and said on the boards like all others, but that no tile leads to.
    The page gets a number for each of them. Without the file every word has its tile."""
    if not listed.exists():
        return
    lists, tag = json.loads(listed.read_text(encoding="utf-8"))["words"], json.loads((out / "pack.json").read_text(encoding="utf-8"))["tag"]
    chosen = set(lists.get(tag) or lists.get(tag.split("-")[0]) or [])
    for path in sorted((out / "lessons").glob("*.json")) if chosen else []:
        lesson, changed = json.loads(path.read_text(encoding="utf-8")), False
        for step in lesson["steps"]:
            if offered := chosen & {*step.get("offer", []), *step.get("rungs", []), step.get("start")}:
                raise SystemExit(f"{path.name}: the lesson itself offers a listed word: {' '.join(sorted(offered))}")
            if led := chosen & set(step.get("real", [])):
                step["dim"], changed = sorted(short(w) for w in led), True
                if "twins" in step:
                    step["twins"] = [t for words in step["twins"] if len(t := [w for w in words if w not in led]) > 1]
        if changed:
            path.write_text(json.dumps(lesson, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    add_lessons(Path(sys.argv[1]), Path(sys.argv[2]))
