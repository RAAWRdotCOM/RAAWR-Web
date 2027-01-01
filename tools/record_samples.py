"""Record the small sample languages, whose voices the app does not have.

    record_samples.py takes TAG ...     several takes of every word and sentence
    record_samples.py new TAG ...       the same, only for words without a recording, or whose line in
                                        languages/TAG/spoken.tsv (word, tab, symbols for the voice) changed
    record_samples.py rushed TAG ...    slower takes of the words said much too fast (see pace.py)
    record_samples.py jobs              list of takes, for a speech recognizer
    record_samples.py keep HEARD.json   keep the best take of each

READER_VOICES is a folder that holds the voices named in language.json. Takes
go to READER_TAKES. Sounds come from eSpeak NG for the voice's own language, not
from the page's IPA, except where "sounds" is "ipa" (Filipino, which eSpeak NG
lacks). The recognizer's file is the job list with "heard" added to each job.
It is only a filter for takes that went wrong: it does not judge an accent.

A word is taken alone, and also cut from the middle of the word said three
times, because some voices garble a word that stands alone.
"""
from __future__ import annotations

import json
import os
import re
import sys
import unicodedata
from pathlib import Path

import numpy as np

from common import LANGUAGES, RECORDINGS, ends_sentence, language, read_passages, read_words, messages, tokenize
from pace import RUSHED, usual
from record import MARKS, Recorder, mp3

from piper import PiperVoice, SynthesisConfig
from piper.phonemize_espeak import EspeakPhonemizer

VOICES, TAKES = Path(os.environ["READER_VOICES"]), Path(os.environ["READER_TAKES"])
ESPEAK = EspeakPhonemizer()
# Quebec says t and d as ts and dz before i and y. A European voice can do that much.
QUEBEC = re.compile("([td])(?=[ˈˌ]?[iyjɥ])")
# The Nepali voice's nearest learned sounds, for Filipino.
NEPALI = {"ʔ": "", "f": "pʰ", "v": "b", "z": "ɟ", "ɛ": "e", "ɔ": "o"}
STOPS = " .,?!;:"


class SampleRecorder(Recorder):
    def __init__(self, tag: str) -> None:
        self.about = language(tag)["voice"]
        self.model = self.about["model"]
        self.voice = PiperVoice.load(str(VOICES / f"{self.model}.onnx"), include_alignments=True)
        self.rate = self.voice.config.sample_rate
        self.known = set(self.voice.config.phoneme_id_map)
        self.options = {"speaker_id": self.about["speaker"]} if "speaker" in self.about else {}
        self.shift = {}

    def sounds(self, text: str, ipas: list[str]) -> list[str]:
        """The voice's symbols, with one space between words."""
        if self.about["sounds"] == "ipa":
            parts = []
            for word, ipa in zip(text.split(), ipas):
                s = "".join(NEPALI.get(c, c) for c in ipa.replace(" ", ""))
                vowels = [m.start() for m in re.finditer("[aeiou]", s)]
                k = vowels[-2] if len(vowels) > 1 else vowels[0]
                end = re.search("[.,?!]", word)
                parts.append(s[:k] + "ˈ" + s[k:] + (end.group() if end else ""))
            joined = " ".join(parts)
        else:
            joined = "".join("".join(s) for s in ESPEAK.phonemize(self.about["sounds"], text))
            joined = unicodedata.normalize("NFD", joined).replace("-", "")
        if self.about.get("quebec"):
            joined = QUEBEC.sub(lambda m: m[1] + {"t": "s", "d": "z"}[m[1]], joined)
        unknown = {c for c in joined if c not in self.known}
        if unknown:
            print("  not in the voice, left out:", unknown, text)
        joined = "".join(c for c in joined if c in self.known).strip()
        if len(joined.split()) != len(text.split()):
            raise SystemExit(f"words and sounds do not line up: {text} / {joined}")
        return list(joined if joined[-1] in ".?!" else joined + ".")

    def set(self, noise: float, length: float) -> None:
        self.settings = SynthesisConfig(normalize_audio=False, noise_scale=noise, noise_w_scale=noise, length_scale=length, **self.options)

    def middle(self, symbols: list[str]):
        """The word cut from the middle of itself said three times."""
        core = [s for s in symbols if s not in ".?!"]
        gap = [",", " "]
        audio, times = self.speak(core + gap + core + gap + core + ["."])
        cuts = [i for i, t in enumerate(times) if t[0] == ","]
        inside = [t for t in times[cuts[0] + 1:cuts[1]] if t[0] != " "]
        at = lambda ms: int(ms * self.rate / 1000)
        # Cut in the quietest part of each pause.
        level = np.convolve(np.abs(audio), np.ones(self.rate // 100) / (self.rate // 100), "same")
        def quiet(a, b):
            a, b = at(a), max(at(b), at(a) + 1)
            return a + int(np.argmin(level[a:b]))
        before = [t for t in times[:cuts[0]] if t[0] not in STOPS][-1]
        after = [t for t in times[cuts[1] + 1:] if t[0] not in STOPS][0]
        a = quiet((before[2] + inside[0][1]) / 2, inside[0][1]); b = quiet(inside[-1][2], (inside[-1][2] + after[1]) / 2 + 20)
        a, b = max(a, at(inside[0][1] - 90)), min(b, at(inside[-1][2] + 260))
        piece, n = audio[a:b].copy(), at(15)
        piece[:n] *= np.linspace(0, 1, n); piece[-n:] *= np.linspace(1, 0, n)
        pad = 40
        shift = a * 1000 / self.rate - pad
        return (np.concatenate([np.zeros(at(pad), "f4"), piece, np.zeros(at(160), "f4")]).astype("f4"),
                [(p, round(x - shift), round(y - shift)) for p, x, y in inside])

    def mouth(self, times) -> list[list]:
        """Timings for the mouth. A tilde belongs to the vowel before it."""
        found: list[list] = []
        for p, a, b in times:
            if found and unicodedata.category(p[0]) == "Mn":
                found[-1][0] = unicodedata.normalize("NFC", found[-1][0] + p); found[-1][2] = b
            elif p not in MARKS and p not in STOPS:
                found.append([p, a, b])
        return found


def takes(tag: str, only_new: bool = False, rushed: bool = False) -> None:
    r, folder, rows = SampleRecorder(tag), TAKES / tag, []
    folder.mkdir(parents=True, exist_ok=True)

    def add(name, text, symbols, made, starts=None, first=0):
        audio, times = made
        file = folder / f"{len(rows):04d}.mp3"
        file.write_bytes(mp3(audio, r.rate))
        rows.append(dict(name=name, text=text, rushed=rushed, pace=pace(r.mouth(times)), file=str(file), language=tag.split("-")[0].replace("fil", "tl"), detect=False,
                         entry={"spoken": "".join(symbols), "times": r.mouth(times)} | ({"from": first, "starts": starts} if starts else {})))

    words = {w["word"]: w for w in read_words(tag)}
    old = json.loads((RECORDINGS / tag / "index.json").read_text(encoding="utf-8")) if only_new else {}
    file = LANGUAGES / tag / "spoken.tsv"
    spoken = dict(line.split("\t") for line in file.read_text(encoding="utf-8").splitlines() if line and line[0] != "#") if file.exists() else {}
    spoken = {w: list(unicodedata.normalize("NFD", s) + ".") for w, s in spoken.items()}
    if lost := {c for s in spoken.values() for c in s} - r.known:
        raise SystemExit(f"{file}: not in the voice: {lost}")
    pace = usual(old)
    have = {n for n, e in old.items() if (rushed and (n.startswith("say:") or pace(e["times"]) >= RUSHED)) or not rushed and (n[-2:] != "~0" or n[:-2] not in spoken or "form" in words[n[:-2]]["variants"][0] or e["spoken"] == "".join(spoken[n[:-2]]))}
    for key, word in words.items():
        for i, v in enumerate(word["variants"]):
            if f"{key}~{i}" in have:
                continue
            shown = v.get("form", key)
            symbols = spoken[shown] if shown in spoken else spoken[key] if i == 0 and key in spoken and "form" not in v else r.sounds(shown, [v.get("ipa", "")])
            for noise, length, cut in ((.3, 1.1, True), (.2, 1.2, True), (.2, 1.1, False), (.3, 1.25, False), (.4, 1.2, True)) if not rushed else \
                    ((.2, 1.3, False), (.3, 1.45, False), (.2, 1.6, False), (.3, 1.4, True), (.2, 1.6, True), (.4, 1.5, False)):
                r.set(noise, length)
                add(f"{key}~{i}", shown, symbols, r.middle(symbols) if cut else r.speak(symbols))
    # Short messages the Reader says itself, such as "I don't know this word yet."
    for name, text in messages(tag).items():
        if f"say:{name}" not in have or old[f"say:{name}"].get("text", text) != text:
            symbols = r.sounds(text, [""] * len(text.split()))
            for noise, length in ((.5, 1.0), (.3, 1.05), (.3, 1.1), (.2, 1.15), (.1, 1.2)):
                r.set(noise, length)
                add(f"say:{name}", text, symbols, r.speak(symbols))
    for passage in [] if only_new else read_passages(tag):
        tokens, first = tokenize(passage["text"]), 0
        for i in range(len(tokens)):
            if not ends_sentence(tokens, i):
                continue
            part = tokens[first:i + 1]
            text = " ".join("".join(t) for t in part)
            symbols = r.sounds(text, [words[w.lower()]["variants"][0].get("ipa", "") for _, w, _ in part])
            for noise, length in ((.5, 1.0), (.3, 1.05), (.3, 1.1)):
                r.set(noise, length)
                made = r.speak(symbols)
                starts, new = [], True
                for p, a, _ in made[1]:
                    if p == " ":
                        new = True
                    elif new and p not in MARKS and p not in STOPS:
                        starts.append(a); new = False
                if len(starts) != len(part):
                    raise SystemExit(f"{len(starts)} words timed of {len(part)}: {text}")
                add(f"passage:{passage['id']}:{first}", text, symbols, made, starts, first)
            first = i + 1
    (folder / "takes.json").write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
    print(tag, len(rows), "takes")


def plain(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFC", text.lower()) if c.isalnum())


def distance(a: str, b: str) -> int:
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        last, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            last, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, last + (x != y))
    return row[-1]


def sound(tag: str, text: str) -> str:
    """What eSpeak NG would say, so that "elle" heard as "elles" counts as right."""
    voice = language(tag)["voice"]["sounds"]
    if voice == "ipa":
        return plain(text)
    said = "".join("".join(s) for s in ESPEAK.phonemize(voice, re.sub(r"[^\w\s'’-]", " ", text).lower()))
    return "".join(c for c in unicodedata.normalize("NFD", said) if c.isalpha() or c == "\u0303")


def keep(heard: list[dict]) -> None:
    # Takes heard right come first; of those, the one nearest the usual pace.
    by_tag: dict[str, dict] = {}
    for job in heard:
        by_tag.setdefault(Path(job["file"]).parent.name, {}).setdefault(job["name"], []).append(job)
    for tag, names in by_tag.items():
        folder, right, poor = RECORDINGS / tag, {"word": 0, "sentence": 0}, []
        folder.mkdir(parents=True, exist_ok=True)
        old = folder / "index.json"
        index = json.loads(old.read_text(encoding="utf-8")) if old.exists() else {}
        pace = usual(index)
        for name, jobs in names.items():
            for job in jobs:
                job["far"] = distance(plain(job["text"]), plain(job["heard"])) / len(plain(job["text"]))
                if job["far"] and plain(job["heard"]) and sound(tag, job["text"]) == sound(tag, job["heard"]):
                    job["far"] = 0
            best = min(jobs, key=lambda j: (j["far"], abs(j.get("pace", 1) - 1)))
            if best.get("rushed") and (best["far"] or best["pace"] < max(.6, min(RUSHED, pace(index[name]["times"]) + .1))):
                poor.append(f"{best['text']} stays"); continue
            data = Path(best["file"]).read_bytes()
            stamp = __import__("hashlib").sha1(data).hexdigest()[:16]
            (folder / f"{stamp}.mp3").write_bytes(data)
            index[name] = {"stamp": stamp} | best["entry"] | ({"text": best["text"]} if name.startswith("say:") else {})
            kind = "sentence" if name.startswith("passage:") else "word"
            right[kind] += best["far"] == 0
            if best["far"]:
                poor.append(f"{best['text']}>{best['heard']}")
        (folder / "index.json").write_text(json.dumps(index, ensure_ascii=False), encoding="utf-8")
        n = sum(k.startswith("passage:") for k in names)
        print(f"{tag}: {right['word']} of {len(names) - n} words and {right['sentence']} of {n} sentences written exactly; others: {'; '.join(poor)}")


if __name__ == "__main__":
    command, *rest = sys.argv[1:]
    if command in ("takes", "new", "rushed"):
        for one in rest:
            takes(one, command != "takes", command == "rushed")
    elif command == "jobs":
        rows = [r for f in sorted(TAKES.glob("*/takes.json")) for r in json.loads(f.read_text(encoding="utf-8"))]
        (TAKES / "jobs.json").write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8"); print(len(rows), "takes")
    else:
        keep(json.loads(Path(rest[0]).read_text(encoding="utf-8")))
