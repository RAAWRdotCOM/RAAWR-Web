"""Make the recordings of a language pack with its Piper voice.

    python web/tools/record.py en-US [--redo WORD ...]

Records the most common words, every word of the sample passages, and the
passages sentence by sentence. Finished recordings are kept in
web/recordings/<tag>/ (not in Git) and are not made again. Settings are the
app's own, from data/map_index/sanitizer_profiles.json. Needs ffmpeg.

A language with "slowSentences" in its language.json also gets each sentence
spoken slowly by the voice, at that share of the normal speed. The page uses
it for slow reading, so the browser hardly has to stretch the sound.

The voice varies from take to take. No speech recognizer is used here. For
words ending in p, b, t, d, k or g, several takes are made and the one with the
clearest release is kept, because this English voice often drops it. A word said
much faster than usual is also taken again.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import time
import unicodedata

import numpy as np

from common import RECORDINGS, ROOT, ends_sentence, language, messages, read_passages, read_words, tokenize, word_key

from pace import RUSHED, usual

from piper import PiperVoice, SynthesisConfig
from src.engine.phoneme_sanitizer import sanitize_token
from src.engine.phoneme_timing import timings_from_piper_chunks
from src.engine.sentence_speech import open_pauses, sentence_symbols
from src.engine.voice_spelling import final_symbol, sounds_for_mouth, spell_for_voice, synthesis_options

MARKS = set("ˈˌ^$_ː")
TAKES = 6
SENTENCE_TAKES, SHORT_STOP = 12, 110  # ms: the closed part of a "t" or "k" can last that long


class Recorder:
    def __init__(self, model: str) -> None:
        self.model = model
        self.voice = PiperVoice.load(str(ROOT / "data/voices" / f"{model}.onnx"), include_alignments=True)
        self.rate = self.voice.config.sample_rate
        self.known = set(self.voice.config.phoneme_id_map)
        self.end = final_symbol(model)
        self.options = synthesis_options(model)
        self.settings = SynthesisConfig(normalize_audio=False, **self.options)
        self.pace = lambda times: 1.0  # see pace.py

    def symbols(self, ipa: str, word: str, in_sentence: bool = False) -> list[str]:
        """The voice's own symbols for a word."""
        sounds = ipa.replace("|", " ").split()
        if self.model.startswith("en_US"):
            # The dictionary writes "coin" oɪ and "door" oɹ. The voice learned ɔɪ and ɔːɹ
            # and mumbles the others.
            sounds = list(re.sub("o(?=[ɪɹ])", "ɔ", "".join(sounds)))
        spelled = spell_for_voice(sounds, self.model, word, in_sentence)
        return [q for s in spelled for q in [sanitize_token(s, self.known, self.model)[0]] if q]

    def speak(self, symbols: list[str]):
        """Sound samples and timings, with quiet, faded edges so nothing pops or is cut."""
        rate = self.rate
        at = lambda ms: int(ms * rate / 1000)
        self.voice.phonemize = lambda _text: [symbols]
        chunks = list(self.voice.synthesize("x", self.settings, include_alignments=True))
        audio = np.concatenate([c.audio_float_array for c in chunks]).astype("float32")
        audio, times = open_pauses(audio, timings_from_piper_chunks(chunks, rate, 0) or [], rate)
        said = [t for t in times if t.phoneme not in MARKS and t.phoneme not in " .,?!;:"]
        if not said:
            raise ValueError("the voice gave no sound timings")
        first, last = max(0, at(said[0].start_ms - 80)), at(said[-1].end_ms)
        level = np.convolve(np.abs(audio), np.ones(rate // 100) / (rate // 100), "same")
        loud = np.nonzero(level > level.max() * .004)[0]
        end = min(len(audio), max(last + at(30), min(loud[-1], last + at(220))) + at(40))
        audio = audio[first:end].copy()
        fade = lambda n: (1 - np.cos(np.linspace(0, np.pi, n))) / 2
        audio[:at(20)] *= fade(at(20))
        audio[-at(40):] *= fade(at(40))[::-1]
        # Even loudness by the loud part, not by a single peak.
        power = np.convolve(audio * audio, np.ones(rate // 20) / (rate // 20), "same")
        audio *= .16 / max(np.sqrt(np.percentile(power, 90)), 1e-4)
        audio *= min(1, .9 / max(np.abs(audio).max(), 1e-6))
        audio = np.concatenate([np.zeros(at(40), "f4"), audio.astype("f4"), np.zeros(at(160), "f4")])
        shift = first * 1000 / rate - 40
        return audio, [(t.phoneme, round(t.start_ms - shift), round(t.end_ms - shift)) for t in times]

    def hesitation(self, audio, times) -> float:
        """The longest quiet stretch, in ms, that is not at a comma or another mark."""
        step = self.rate // 200
        level = np.sqrt((audio[:len(audio) // step * step].reshape(-1, step) ** 2).mean(1))
        quiet = np.convolve(level, np.ones(3) / 3, "same") < .05 * np.percentile(level, 90)
        said = [i for i, t in enumerate(times) if t[0] not in MARKS and t[0] not in " .,?!;:"]
        quiet[:times[said[0]][2] // 5] = quiet[times[said[-1]][1] // 5:] = False
        for i, j in zip(said, said[1:]):
            if any(t[0] in ".,?!;:" for t in times[i:j]):
                quiet[times[i][1] // 5:times[j][2] // 5] = False
        edges = np.flatnonzero(np.diff(np.concatenate(([0], quiet.astype(int), [0]))))
        return float(max(edges[1::2] - edges[::2], default=0) * 5)

    def sentence(self, symbols: list[str]):
        """The voice sometimes stops where nobody would. The take with the shortest such stop."""
        best = None
        for _ in range(SENTENCE_TAKES):
            take = self.speak(symbols)
            stop = self.hesitation(*take)
            if best is None or stop < best[0]:
                best = (stop, take)
            if stop <= SHORT_STOP:
                break
        return best[1]

    def slow_sentence(self, symbols: list[str], usual_ms: float, pace: float):
        """The sentence spoken by a slower voice, close to usual_ms / pace long."""
        settings, base = self.settings, self.options.get("length_scale", self.voice.config.length_scale)
        scale, best = base / pace, None
        try:
            for _ in range(8):
                self.settings = SynthesisConfig(normalize_audio=False, **{**self.options, "length_scale": scale})
                audio, times = self.speak(symbols)
                said = self.mouth(times)  # the sounds only, as in usual_ms: no marks or closing silence
                ratio = (said[-1][2] - said[0][1]) * pace / usual_ms
                if best is None or abs(np.log(ratio)) < best[0]:
                    best = (abs(np.log(ratio)), audio, times)
                if best[0] < .03:
                    break
                scale /= ratio
        finally:
            self.settings = settings
        return best[1:]

    def release(self, audio, times) -> float:
        """Loudness of the last sound's release against the loudest part, in dB."""
        last = [t for t in times if t[0] not in MARKS and t[0] not in " .,?!;:"][-1]
        step = self.rate // 100
        level = 20 * np.log10(np.sqrt((audio[:len(audio) // step * step].reshape(-1, step) ** 2).mean(1)) + 1e-6)
        start = max(0, last[1] // 10 - 3)
        closed = next((i for i in range(start, len(level)) if level[i] - level.max() < -28), None)
        return float(level[closed + 1:].max() - level.max()) if closed is not None and closed + 1 < len(level) else -60.0

    def word(self, symbols: list[str]):
        spoken = symbols + ([self.end] if self.end else [])
        best = None
        stop = symbols[-1] in "pbtdkɡ" and self.model.startswith("en_")
        for _ in range(TAKES):
            take = self.speak(spoken)
            slow = min(self.pace(self.mouth(take[1])), RUSHED)
            score = (slow, self.release(*take) if stop else 0)
            if best is None or score > best[0]:
                best = (score, take)
            if slow >= RUSHED and score[1] > -20:
                break
        return best[1]

    def mouth(self, times) -> list[list]:
        return [[sounds_for_mouth(p, self.model), a, b] for p, a, b in times
                if p not in MARKS and p not in " .,?!;:"]


def mp3(audio, rate: int) -> bytes:
    return subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", "-", "-c:a", "libmp3lame",
         "-b:a", "48k", "-write_xing", "0", "-id3v2_version", "0", "-map_metadata", "-1", "-f", "mp3", "-"],
        input=audio.tobytes(), capture_output=True, check=True).stdout


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("tag")
    parser.add_argument("--redo", nargs="*", default=[], help="words to record again")
    options = parser.parse_args()
    settings = language(options.tag)
    if not settings.get("voice"):
        raise SystemExit(f"{options.tag} has no voice in language.json")
    recorder = Recorder(settings["voice"]["model"])
    folder = RECORDINGS / options.tag
    folder.mkdir(parents=True, exist_ok=True)
    index_path = folder / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {}
    recorder.pace = usual(index)
    words = {w["word"]: w for w in read_words(options.tag)}
    passages = read_passages(options.tag)
    used = {word_key(w) for p in passages for _, w, _ in tokenize(p["text"])}
    unknown = sorted(used - set(words))
    if unknown:
        raise SystemExit(f"passage words missing from words.jsonl: {unknown}")
    wanted = [w for key, w in words.items() if key in used or w.get("rank", 0) <= settings["record"]["top"]]
    settings_id = json.dumps([recorder.model, recorder.options], sort_keys=True)
    made, start = 0, time.time()

    def keep(name: str, symbols: list[str], make, extra=None, redo=False, kind="") -> None:
        nonlocal made
        stamp = hashlib.sha1((settings_id + "".join(symbols) + kind).encode()).hexdigest()[:16]
        if not redo and index.get(name, {}).get("stamp") == stamp and (folder / f"{stamp}.mp3").exists():
            return
        audio, times = make(symbols)
        (folder / f"{stamp}.mp3").write_bytes(mp3(audio, recorder.rate))
        index[name] = {"stamp": stamp, "spoken": "".join(symbols), "times": recorder.mouth(times)}
        if extra:
            index[name] |= extra(times)
        made += 1
        if made % 100 == 0:
            index_path.write_text(json.dumps(index, ensure_ascii=False), encoding="utf-8")
            print(made, "recorded", round(time.time() - start), "s", flush=True)

    for word in wanted:
        for i, variant in enumerate(word["variants"]):
            if variant.get("ipa"):
                keep(f"{word['word']}~{i}", recorder.symbols(variant["ipa"], word["word"]), recorder.word,
                     redo=word["word"] in options.redo)
    for passage in passages:
        tokens, first = tokenize(passage["text"]), 0
        for i in range(len(tokens)):
            if not ends_sentence(tokens, i):
                continue
            part = tokens[first:i + 1]
            ipa = [words[word_key(w)]["variants"][int(passage.get("variants", {}).get(str(first + n), 0))].get("ipa", "")
                   for n, (_, w, _) in enumerate(part)]
            symbols = sentence_symbols(["".join(t) for t in part],
                                       [recorder.symbols(s, t[1], True) for s, t in zip(ipa, part)], recorder.known)

            def starts(times, count=len(part), at=first):
                found, new = [], True
                for p, a, _ in times:
                    if p == " ":
                        new = True
                    elif new and p not in MARKS and p not in ".,?!;:":
                        found.append(a)
                        new = False
                if len(found) != count:
                    raise ValueError(f"{len(found)} words heard in a sentence of {count}")
                return {"from": at, "starts": found}

            name = f"passage:{passage['id']}:{first}"
            keep(name, symbols, recorder.sentence, starts, redo=name in options.redo)
            if slow := settings["record"].get("slowSentences"):
                length = index[name]["times"][-1][2] - index[name]["times"][0][1]
                keep(f"{name}@{slow}", symbols, lambda s: recorder.slow_sentence(s, length, slow), starts, kind=f"@{slow}")
            first = i + 1
    # Short messages the Reader says itself, such as "I don't know this word yet."
    if says := messages(options.tag):
        from piper.phonemize_espeak import EspeakPhonemizer
        for name, text in says.items():
            spoken = "".join(EspeakPhonemizer().phonemize(recorder.voice.config.espeak_voice, text)[0])
            keep(f"say:{name}", [c for c in unicodedata.normalize("NFD", spoken) if c in recorder.known], recorder.sentence, redo=f"say:{name}" in options.redo)
    index_path.write_text(json.dumps(index, ensure_ascii=False), encoding="utf-8")
    print(f"{options.tag}: {made} new recordings, {len(index)} in all, {round(time.time() - start)} s")


if __name__ == "__main__":
    main()
