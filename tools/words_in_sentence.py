"""Record single words inside a sentence and cut them out, for a voice that mumbles lone words.

    python tools/words_in_sentence.py takes TAG FOLDER       makes takes of every recorded word, and FOLDER/jobs.json for a speech recognizer
    python tools/words_in_sentence.py keep TAG FOLDER HEARD  keeps the best take of each word in recordings/TAG

The sentence is "carrier" in language.json: the words before and after. A listener found the
Mexican voice hard to understand on lone words and easy on the same words cut from a sentence.
A take counts if the recognizer heard the word, or one that sounds the same, and if the cut starts
in a pause, so that nothing of the word before is in it; among those, the
one closest to an even speed is kept: a fixed time plus the same time for each sound. A word
whose old recording was recognized but no new take was keeps the old one.
"""
from __future__ import annotations

import hashlib
import json
import re
import statistics
import subprocess
import sys
import unicodedata
import wave
from pathlib import Path

import numpy as np

from common import RECORDINGS, language, read_words
from record import MARKS, Recorder, SynthesisConfig, mp3

STOPS = set(" .,?!;:")
PACES = [1.1, 1.2, 1.2, 1.3, 1.3, 1.4, 1.4, 1.5]  # length_scale of each take


def inside(recorder: Recorder, before: list[str], word: list[str], after: list[str]):
    """The word cut out in the quietest part of the pause on each side, with its timings."""
    audio, times = recorder.speak(before + [",", " "] + word + [",", " "] + after + ["."])
    groups = [[]]
    for t in times:
        if t[0] in STOPS:
            if groups[-1]:
                groups.append([])
        elif t[0] not in MARKS:
            groups[-1].append(t)
    k, ms = len("".join(before).split()), recorder.rate / 1000
    said = groups[k]
    level = np.convolve(np.abs(audio), np.ones(int(5 * ms)) / int(5 * ms), "same")
    quiet = lambda a, b: int(a * ms) + int(np.argmin(level[int(a * ms):max(int(b * ms), int(a * ms) + 1)]))
    first, last = said[0][1], said[-1][2]
    a = max(0, quiet((groups[k - 1][-1][2] + first) / 2 - 15, first + 5), int((first - 90) * ms))
    b = min(quiet(last - 5, (last + groups[k + 1][0][1]) / 2 + 15), int((last + 200) * ms))
    piece, n, lead = audio[a:b].copy(), int(10 * ms), 60
    piece[:n] *= np.linspace(0, 1, n)
    piece[-n:] *= np.linspace(1, 0, n)
    shift = a / ms - lead
    return np.concatenate([np.zeros(int(lead * ms)), piece, np.zeros(int(150 * ms))]).astype("f4"), [(p, round(x - shift), round(y - shift)) for p, x, y in said]


def save(path: Path, audio, rate: int) -> None:
    with wave.open(str(path), "wb") as out:
        out.setnchannels(1); out.setsampwidth(2); out.setframerate(rate)
        out.writeframes((np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes())


def takes(tag: str, folder: Path) -> None:
    settings, folder_in = language(tag), RECORDINGS / tag
    recorder, index = Recorder(settings["voice"]["model"]), json.loads((folder_in / "index.json").read_text(encoding="utf-8"))
    spell = lambda text: [c for c in unicodedata.normalize("NFD", "".join(recorder.voice.phonemize(text)[0])) if c in recorder.known and c not in ".,"]
    before, after = (spell(text) for text in settings["carrier"])
    folder.mkdir(parents=True, exist_ok=True)
    jobs, code = [], tag.split("-")[0]
    for word in read_words(tag):
        for i, variant in enumerate(word["variants"]):
            name = f"{word['word']}~{i}"
            if name not in index or not variant.get("ipa"):
                continue
            symbols, stem = recorder.symbols(variant["ipa"], word["word"]), hashlib.sha1(name.encode()).hexdigest()[:12]
            job = dict(name=name, text=word["word"], language=code, detect=False)
            jobs.append(job | dict(way="old", file=str(folder_in / f"{index[name]['stamp']}.mp3")))
            for n, pace in enumerate(PACES):
                recorder.settings = SynthesisConfig(normalize_audio=False, noise_scale=.2, noise_w_scale=.2, length_scale=pace)
                audio, times = inside(recorder, before, symbols, after)
                file = folder / f"{stem}-{n}.wav"
                save(file, audio, recorder.rate)
                jobs.append(job | dict(way=f"sentence {pace}", file=str(file), symbols=symbols, times=recorder.mouth(times)))
        if len(jobs) % 450 == 0:
            print(len(jobs), flush=True)
    (folder / "jobs.json").write_text(json.dumps(jobs, ensure_ascii=False), encoding="utf-8")
    print(len(jobs), "takes")


def runs_in(path: str) -> bool:
    """Whether the cut starts in the middle of sound, so that a bit of the word before may be in it. The ends always lie in a pause."""
    with wave.open(path) as f:
        rate, x = f.getframerate(), np.frombuffer(f.readframes(f.getnframes()), "<i2").astype("f4") / 32768
    ms = rate / 1000
    loud = np.sqrt(np.convolve(x ** 2, np.ones(int(20 * ms)) / int(20 * ms), "valid").max())
    return bool(np.sqrt(np.mean(x[int(68 * ms):int(88 * ms)] ** 2)) > loud * 10 ** (-30 / 20))


def keep(tag: str, folder: Path, heard: Path) -> None:
    from piper.phonemize_espeak import EspeakPhonemizer
    espeak, settings, folder_in = EspeakPhonemizer(), language(tag), RECORDINGS / tag
    plain = lambda s: re.sub(r"[^\w']", "", unicodedata.normalize("NFC", s.lower()))
    sound = lambda s: re.sub(r"\W", "", "".join("".join(x) for x in espeak.phonemize(settings["voice"]["sounds"], s))) if s else ""
    index, by = json.loads((folder_in / "index.json").read_text(encoding="utf-8")), {}
    for job in json.loads(heard.read_text(encoding="utf-8")):
        a, b = plain(job["heard"]), plain(job["text"])
        job["right"] = a == b or bool(a) and sound(a) == sound(b)
        by.setdefault(job["name"], []).append(job)
    long = lambda t: t[-1][2] - t[0][1]
    new = [j for js in by.values() for j in js if j["way"] != "old"]
    each, fixed = np.polyfit([len(j["times"]) for j in new], [long(j["times"]) for j in new], 1)
    off = lambda times: abs(np.log(long(times) / (fixed + each * len(times))))
    count, spread, kept, weak, joined = {"old": 0, "new": 0}, {"old": [], "new": []}, [], [], []
    for name, jobs in by.items():
        old, mine = jobs[0], jobs[1:]
        good = [j for j in mine if j["right"]]
        clean = [j for j in good if not runs_in(j["file"])]
        if good and not clean:
            joined.append(name)
            if old["right"]:
                kept.append(name)
                continue
        good = clean or good
        count["old"] += old["right"]
        count["new"] += bool(good)
        spread["old"].append(off(index[name]["times"]))
        if not good:
            weak.append(f"{name} ({', '.join(sorted({j['heard'][:14] for j in mine}))})")
            if old["right"]:
                kept.append(name)
                continue
        best = min(good or mine, key=lambda j: off(j["times"]))
        spread["new"].append(off(best["times"]))
        with wave.open(best["file"]) as f:
            rate, audio = f.getframerate(), np.frombuffer(f.readframes(f.getnframes()), "<i2").astype("f4") / 32768
        stamp = hashlib.sha1((settings["voice"]["model"] + "".join(best["symbols"]) + "inside " + " / ".join(settings["carrier"])).encode()).hexdigest()[:16]
        (folder_in / f"{stamp}.mp3").write_bytes(mp3(audio, rate))
        index[name] = {"stamp": stamp, "spoken": "".join(best["symbols"]), "times": best["times"]}
    (folder_in / "index.json").write_text(json.dumps(index, ensure_ascii=False), encoding="utf-8")
    print(f"{len(by)} words. Recognized: before {count['old']}, now {count['new']}. Kept the old one: {kept}")
    print(f"usual length: {fixed:.0f} ms + {each:.0f} ms a sound; middle distance from it: before {statistics.median(spread['old']):.0%}, now {statistics.median(spread['new']):.0%}")
    print("recognized, but every take starts inside the sound:", joined)
    print("not recognized in any new take:", "; ".join(weak))


if __name__ == "__main__":
    if sys.argv[1] == "takes":
        takes(sys.argv[2], Path(sys.argv[3]))
    else:
        keep(sys.argv[2], Path(sys.argv[3]), Path(sys.argv[4]))
