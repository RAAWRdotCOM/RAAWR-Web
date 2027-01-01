"""Single sounds for tapping a letter group.

    python web/tools/cut_sounds.py [--letters sounds.json] [TAG ...]

Every group of letters in words.jsonl names its sounds, such as "a ɪ". For each
one this keeps a short recording in web/recordings/TAG/sounds/. They come from:

  letters  Computer-made American English sounds, all in OpenAI's voice "marin":
           Open Letter Sounds (CC0), and sh, ch, th, ng, aw, zh and others made the
           same way for this project. Chosen by ear. OpenAI's terms do not allow
           training a competing model on them: never use these to train a voice.
  voice    The language's own voice asked for that sound alone (en-US only).
  cut      The clearest example cut out of the recorded words of this language.
  picked   Chosen by ear and kept in web/recordings/TAG/picked-sounds/. These replace
           the others.

--letters is the sounds.json of the lessons page.
"""
from __future__ import annotations

import argparse
import base64
import collections
import difflib
import hashlib
import json
import shutil
import subprocess
import unicodedata

import numpy as np

from common import LANGUAGES, RECORDINGS, language, read_words, sounds_of

RATE = 22050
LETTERS = {"b": "b", "k": "k", "d": "d", "f": "f", "ɡ": "ɡ", "h": "h", "d͡ʒ": "dʒ", "d ʒ": "dʒ", "l": "l", "m": "m", "n": "n",
           "p": "p", "k w": "kw", "ɹ": "ɹ", "s": "s", "t": "t", "v": "v", "w": "w", "k s": "ks", "j": "j", "z": "z",
           "ʃ": "ʃ", "t͡ʃ": "tʃ", "t ʃ": "tʃ", "θ": "θ", "ð": "ð", "ŋ": "ŋ", "ʒ": "ʒ", "ʊ": "ʊ", "ə": "ə", "ɔ": "ɔ"}
VOICE = {"æ": "æ", "ɛ": "ɛ", "ɪ": "ɪ", "ɑ": "ɑ", "ʌ": "ʌ", "i": "i", "u": "u", "a ɪ": "aɪ", "a ʊ": "aʊ", "e ɪ": "eɪ", "o ʊ": "oʊ",
         "ɔ ɪ": "ɔɪ", "o ɪ": "ɔɪ", "ɚ": "ɚ", "ɝ": "ɚ", "ə ɹ": "ɚ", "j u": "ju", "ə l": "əl", "l̩": "əl"}
STOPS = set("pbtdkɡʈɖ")
VOICELESS = set("ptkfsʃθhxçʈ")
ms = lambda n: int(n * RATE / 1000)


def decode(data: bytes) -> np.ndarray:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", "-", "-f", "f32le", "-ac", "1", "-ar", str(RATE), "-"],
                         input=data, capture_output=True, check=True).stdout
    return np.frombuffer(raw, "f4").copy()


def encode(audio: np.ndarray) -> bytes:
    return subprocess.run(["ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-c:a", "libmp3lame",
                           "-b:a", "48k", "-map_metadata", "-1", "-id3v2_version", "0", "-write_xing", "0", "-f", "mp3", "-"],
                          input=audio.astype("<f4").tobytes(), capture_output=True, check=True).stdout


def bare(sound: str) -> str:
    """The plain sound, to match the dictionary with the way the voice spells it."""
    if sound.startswith("ʏ\u032f"):
        return "ø"  # the end of German eu
    text = "".join(c for c in unicodedata.normalize("NFD", sound) if unicodedata.category(c) not in ("Mn", "Lm"))
    return text.translate(str.maketrans({"ɝ": "ɜ", "ʁ": "r", "ɾ": "r", "ɹ": "r", "β": "b", "ð": "d", "ɣ": "ɡ", "ɦ": "h", "ä": "a", "ɑ": "a", "ɐ": "ɜ",
                                         "ɥ": "y"}))


def level(audio: np.ndarray) -> float:
    """Loudness of the loud part: the 90th percentile over 20 ms windows."""
    if len(audio) < ms(20):
        return 0.0
    return float(np.sqrt(np.percentile(np.convolve(audio ** 2, np.ones(ms(20)) / ms(20), "valid"), 90)))


def murmur(audio: np.ndarray) -> float:
    """The share of the sound below 900 Hz: a neighboring vowel, when the sound itself has no voice."""
    power = np.abs(np.fft.rfft(audio)) ** 2
    return float(power[:max(1, int(900 * len(audio) / RATE))].sum() / max(power.sum(), 1e-9))


def examples(tag: str):
    """(sounds of a letter group, recording, its timings, first and last timing) for every recorded word."""
    index = json.loads((RECORDINGS / tag / "index.json").read_text(encoding="utf-8"))
    for word in read_words(tag):
        for i, v in enumerate(word["variants"]):
            clip = index.get(f"{word['word']}~{i}")
            if not clip or not v.get("pieces"):
                continue
            wanted, owner = "", []
            for n, p in enumerate(v["pieces"]):
                for s in sounds_of(p[1]):
                    wanted += bare(s); owner += [n] * len(bare(s))
            spoken, entry = "", []
            for n, (s, _, _) in enumerate(clip["times"]):
                spoken += bare(s); entry += [n] * len(bare(s))
            place = {}
            for op, a, b, c, d in difflib.SequenceMatcher(None, wanted, spoken, False).get_opcodes():
                if op == "equal":
                    place.update(zip(range(a, b), range(c, d)))
            for n, p in enumerate(v["pieces"]):
                at = [k for k, o in enumerate(owner) if o == n]
                if at and all(k in place for k in at):
                    hits = [entry[place[k]] for k in at]
                    last = hits[-1]
                    while last + 1 < len(clip["times"]) and not bare(clip["times"][last + 1][0]):
                        last += 1  # breath and tilde marks belong to the sound before them
                    skipped = [h for h in range(hits[0], last) if h not in hits and bare(clip["times"][h][0])]
                    if not skipped and not any(entry[c] in hits and k not in at for k, c in place.items()):
                        yield p[1], word["word"], clip, hits[0], last


def cut(tag: str) -> dict:
    found, sounds = collections.defaultdict(list), {}
    for piece, word, clip, a, b in examples(tag):
        if clip["stamp"] not in sounds:
            sounds[clip["stamp"]] = decode((RECORDINGS / tag / f"{clip['stamp']}.mp3").read_bytes())
        audio, times = sounds[clip["stamp"]], clip["times"]
        start, end = times[a][1], times[b][2]
        part = audio[ms(start):ms(end)]
        if len(part) < ms(20):
            continue
        # How loud this sound is beside its own word, and how long it lasts.
        loud = 20 * np.log10(max(level(part), 1e-5) / max(level(audio), 1e-5))
        alone = (a == 0) + (b == len(times) - 1)  # nothing before or after it: less of a neighbor in it
        if loud < -25:
            continue
        whisper = b == a and bare(times[a][0])[:1] in VOICELESS
        found[piece].append((min(end - start, 220) / 6 + min(loud, 2.0) + 3 * alone - (25 * murmur(part) if whisper else 0), word, clip["stamp"], start, end, times[a:b + 1], loud))
    kept = {}
    for piece, rows in found.items():
        rows.sort(key=lambda r: -r[0])
        _, word, stamp, start, end, times, loud = rows[0]
        audio = sounds[stamp]
        first = bare(times[0][0])[:1]
        lead = 12 if first in STOPS else 0  # keep the start of the puff
        a, b = max(0, ms(start - lead)), min(len(audio), ms(end))
        x = audio[a:b].copy()
        fade_in, fade_out = min(ms(6), len(x) // 5), min(ms(25), len(x) // 3)
        x[:fade_in] *= np.linspace(0, 1, fade_in); x[-fade_out:] *= np.linspace(1, 0, fade_out)
        aim = .07 if bare("".join(t[0] for t in times))[0] in VOICELESS and len(times) == 1 else .14
        x *= min(aim / max(level(x), 1e-4), .9 / max(float(abs(x).max()), 1e-4), 12)
        x = np.concatenate([np.zeros(ms(40), "f4"), x, np.zeros(ms(140), "f4")])
        shift = 40 + lead - start
        kept[piece] = (encode(x), [[p, s + shift, e + shift] for p, s, e in times],
                       {"from": "cut", "word": word, "ms": end - start, "level": round(loud), "examples": len(rows)})
    return kept


def letters(path: str, needed: set[str]) -> dict:
    made = json.loads(open(path, encoding="utf-8").read())
    kept = {}
    for source, names in (("letters", LETTERS), ("voice", VOICE)):
        for piece, name in names.items():
            if piece in needed:
                data, times = made[f"s:{name}"]
                joined = [t for t in times if t[0] != "ː"]
                kept[piece] = (encode(decode(base64.b64decode(data))), joined, {"from": source, "ms": joined[-1][2] - joined[0][1]})
    return kept


def picked(tag: str) -> dict:
    folder = RECORDINGS / tag / "picked-sounds"
    if not (folder / "index.json").exists():
        return {}
    return {piece: ((folder / one["file"]).read_bytes(), one["times"], {"from": "picked", "ms": one["times"][-1][2] - one["times"][0][1]})
            for piece, one in json.loads((folder / "index.json").read_text(encoding="utf-8")).items()}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("tags", nargs="*")
    parser.add_argument("--letters", help="sounds.json of the lessons page, for en-US")
    options = parser.parse_args()
    every = [p.parent.name for p in sorted(RECORDINGS.glob("*/index.json")) if (LANGUAGES / p.parent.name).is_dir()]
    for tag in options.tags or every:
        if not language(tag).get("voice"):
            continue
        clips = cut(tag)
        needed = {p[1] for w in read_words(tag) for v in w["variants"] for p in v.get("pieces") or [] if p[1]}
        if tag == "en-US":
            if not options.letters:
                raise SystemExit("en-US needs --letters")
            clips |= letters(options.letters, needed)
        clips |= picked(tag)
        folder = RECORDINGS / tag / "sounds"
        shutil.rmtree(folder, ignore_errors=True); folder.mkdir(parents=True)
        index = {}
        for piece, (data, times, about) in sorted(clips.items()):
            stamp = hashlib.sha256(piece.encode() + data).hexdigest()[:16]
            (folder / f"{stamp}.mp3").write_bytes(data)
            index[piece] = {"stamp": stamp, "times": times, **about}
        (folder / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        missing = sorted(needed - set(index))
        print(f"{tag}: {len(index)} sounds; none for {len(missing)}: {' | '.join(missing[:30])}")


if __name__ == "__main__":
    main()
