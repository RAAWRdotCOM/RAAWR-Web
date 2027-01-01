"""Pieces for words without a recording: a small set of recorded words, cut into sounds, that pieces.js joins again.

    python web/tools/pieces.py TAG --want WORDS.json [--seconds 300]

WORDS.json holds words the list lacks, as the voice's symbols: {"tootsie": "tˈuːtsˈiː", ...}. The recorded words
that hold the most of their neighbouring sounds are chosen. Writes web/recordings/TAG/pieces.bin (see FORMAT.md).

Piper's own timings are up to 60 ms off, so every edge is first moved to where the sound changes: an average
spectrum for each sound, the best edges by dynamic programming, and again until nothing moves.
"""
from __future__ import annotations

import argparse
import heapq
import json
import re
import subprocess
import unicodedata
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

from build import write_audio
from common import RECORDINGS
from record import mp3

RATE, HOP, GROUP, RARE = 24000, 120, 12, 2.5  # RARE: a pair found in fewer than five words is not worth a word of its own
VOWEL = re.compile("[aeiouyæøœɐɑɒɔəɚɛɜɪʊʌʏᵻ]")
STOPS = set("ptkbdɡg")
GLIDES = ("eɪ", "aɪ", "oʊ", "aʊ", "ɔɪ", "ɔø")
CODE = "".join(chr(c) for c in range(35, 127) if chr(c) not in "\\\"&<>'@")  # one letter for each loudness
ms = lambda n: int(n * RATE / 1000)


def phones(symbols: str) -> list[tuple[str, int]]:
    """The sounds of a spelling and whether each is a stressed vowel. pieces.js has the same rule."""
    out, stress = [], 0
    for c in unicodedata.normalize("NFD", symbols):
        if c in "ˈˌ":
            stress = int(c == "ˈ")
        elif out and (c == "ː" or unicodedata.category(c) == "Mn"):
            out[-1] = (out[-1][0] + c, out[-1][1])
        elif c.isalpha():
            c, vowel = {"ᵻ": "ɪ"}.get(c, c), bool(VOWEL.match(c))
            if vowel and out and out[-1][0] + c in GLIDES:
                out.append((c, out[-1][1]))
                continue
            out.append((c, stress if vowel else 0))
            stress = 0 if vowel else stress
    return out


def bands(count: int, size: int, high: int) -> np.ndarray:
    mel, f = lambda h: 2595 * np.log10(1 + h / 700), np.fft.rfftfreq(size, 1 / RATE)
    e = 700 * (10 ** (np.linspace(mel(80), mel(high), count + 2) / 2595) - 1)
    return np.array([np.clip(np.minimum((f - e[i]) / (e[i + 1] - e[i]), (e[i + 2] - f) / (e[i + 2] - e[i + 1])), 0, None) for i in range(count)])


def edges(sound: dict, times: dict) -> dict:
    """Where each sound starts, and where the last one ends, in ms."""
    F, W, X = bands(20, 512, 10000), np.hanning(300), {}
    for k, a in sound.items():
        n, x = len(a) // HOP, np.pad(a, (150, 450))
        X[k] = np.log(np.abs(np.fft.rfft(np.stack([x[i * HOP:i * HOP + 300] for i in range(n)]) * W, 512)) ** 2 @ F.T + 1e-4).astype("f4")
    first = {k: [t[1] / 5 + 4 for t in times[k]] + [min(len(X[k]), times[k][-1][2] / 5 + 8)] for k in X}
    at = {k: list(v) for k, v in first.items()}
    for _ in range(6):
        seen = defaultdict(list)
        for k, x in X.items():
            b = [0] + [int(round(z)) for z in at[k]] + [len(x)]
            for i, q in enumerate(["#"] + [t[0] for t in times[k]] + ["#"]):
                part = x[b[i]:b[i + 1]]
                half = (len(part) + 1) // 2
                if len(part):
                    seen[q, 0].append(part[:half])
                if len(part) > half:
                    seen[q, 1].append(part[half:])
        model = {q: (np.concatenate(v).mean(0), np.concatenate(v).var(0) + .3) for q, v in seen.items()}
        for q, h in list(model):
            model.setdefault((q, 1 - h), model[q, h])
        for k, x in X.items():
            s, n, C = ["#"] + [t[0] for t in times[k]] + ["#"], len(x), {}
            for q in set(s):
                for h in (0, 1):
                    mean, var = model[q, h]
                    C[q, h] = np.concatenate([[0], np.cumsum((-.5 * ((x - mean) ** 2 / var + np.log(var))).sum(1))])
            near = [np.arange(max(1, min(n - 4, int(z) - 14)), max(2, min(n - 1, int(z) + 16))) for z in first[k]]
            def cost(q, a, b):
                middle = (a + b + 1) // 2
                return C[q, 0][middle] - C[q, 0][a] + C[q, 1][b] - C[q, 1][middle]
            best, back = np.array([cost("#", 0, z) for z in near[0]]), []
            for i in range(1, len(near)):
                a, b = np.broadcast_arrays(near[i - 1][:, None], near[i][None, :])
                v = np.where(b - a >= 3, best[:, None] + cost(s[i], a, np.maximum(a, b)), -1e12)
                j = v.argmax(0)
                back.append(j)
                best = v[j, np.arange(len(j))]
            j = int((best + np.array([cost("#", z, n) for z in near[-1]])).argmax())
            out = [near[-1][j]]
            for i in range(len(back) - 1, -1, -1):
                j = back[i][j]
                out.append(near[i][j])
            at[k] = [float(z) for z in reversed(out)]
    return {k: [round(z * 5) for z in v] for k, v in at.items()}


def pitch(a: np.ndarray, at: int) -> int:
    x = a[max(0, at - 480):at + 480]
    if len(x) < 960 or np.abs(x).max() < .01:
        return 0
    x = x - x.mean()
    c = np.correlate(x, x, "full")[959:]
    k = RATE // 400 + int(np.argmax(c[RATE // 400:RATE // 70]))
    return round(RATE / k) if c[k] > .45 * c[0] else 0


def describe(a: np.ndarray, sounds: list, b: list[int], F: np.ndarray) -> list:
    """For each sound: [symbol, stressed, start, where to cut it, pitch there, loudness of 24 bands there]. Last: [end]."""
    rows, W = [], np.hanning(480)
    for (p, stress), x, y in zip(sounds, map(ms, b), map(ms, b[1:])):
        if p[0] in STOPS:  # in the silence before the burst
            level = np.convolve(np.abs(np.pad(a, 60)), np.ones(120) / 120, "same")[60:-60][x:x + max(1, int((y - x) * .6))]
            cut = x + int(np.argmin(level)) if len(level) else x
        else:
            cut = (x + y) // 2
        part = np.pad(a[max(0, cut - 240):cut + 240], (0, max(0, 480 - len(a[max(0, cut - 240):cut + 240]))))
        loud = np.log(F @ np.abs(np.fft.rfft(part * W, 1024)) ** 2 + 1e-6)
        rows.append([p, stress, round(x * 1000 / RATE), round(cut * 1000 / RATE), pitch(a, cut),
                     "".join(CODE[int(np.clip((v + 14) * 4, 0, len(CODE) - 1))] for v in loud)])
    return rows + [[b[-1]]]


def choose(rows: dict, want: dict, seconds: float) -> list[str]:
    """The words that hold the most of the wanted runs of 2 to 5 sounds for each second of sound."""
    need = defaultdict(float)
    for symbols in want.values():
        q = ["#"] + [f"{p}{s}" for p, s in phones(symbols)] + ["#"]
        for n, w in ((2, .5), (3, 1), (4, .8), (5, .6)):
            for i in range(len(q) - n + 1):
                need[tuple(q[i:i + n])] += w
    has, long = {}, {}
    for k, r in rows.items():
        q = ["#"] + [f"{x[0]}{x[1]}" for x in r[:-1]] + ["#"]
        has[k], long[k] = {tuple(q[i:i + n]) for n in (2, 3, 4, 5) for i in range(len(q) - n + 1)}, (r[-1][0] - r[0][2]) / 1000
    count, chosen, total = defaultdict(int), [], 0
    def gain(k, rare=False):
        if rare:
            return sum(need.get(g, 0) + .01 for g in has[k] if len(g) == 2 and not count[g] and need.get(g, 0) >= RARE) / (long[k] + .05)
        return sum(need.get(g, 0) * (12 if len(g) == 2 and not count[g] else 1 if not count[g] else .25 if count[g] == 1 else 0)
                   for g in has[k]) / (long[k] + .05)
    for rare in (True, False):  # first every pair of neighbours that occurs anywhere, then the longer runs
        heap = [(-gain(k, rare), k) for k in has if k not in chosen]
        heapq.heapify(heap)
        while heap and (rare or total < seconds):
            _, k = heapq.heappop(heap)
            now = gain(k, rare)
            if now <= 0:
                continue
            if heap and now < -heap[0][0] - 1e-9:
                heapq.heappush(heap, (-now, k))
                continue
            chosen.append(k)
            total += long[k]
            for g in has[k]:
                count[g] += 1
        print(f"  {len(chosen)} words, {total:.0f} s" + (" hold every pair of sounds that is not rare" if rare else ""))
    share = lambda n: sum(v for g, v in need.items() if len(g) == n and count[g]) / sum(v for g, v in need.items() if len(g) == n)
    print(f"  held: {share(2):.2%} of the pairs, {share(3):.1%} of three in a row, {share(4):.1%} of four")
    return chosen


def extra(tag: str, rows: dict, want: dict) -> tuple[dict, dict, dict]:
    """New recordings for pairs that no recorded word holds, such as "ɔʃ" for "Frosch". They are only cut up, never shown."""
    from record_samples import SampleRecorder
    pairs = lambda s: {(a, b) for a, b in zip(["#"] + s, s + ["#"])}
    names = lambda s: [f"{p}{x}" for p, x in phones(s)]
    held, need = set().union(*(pairs([f"{x[0]}{x[1]}" for x in r[:-1]]) for r in rows.values())), defaultdict(int)
    for s in want.values():
        for g in pairs(names(s)):
            need[g] += 1
    said = {w.strip(): s for w, s in want.items()}
    left, chosen = {g: n for g, n in need.items() if g not in held and n >= RARE}, []
    has = {w.strip(): pairs(names(s)) for w, s in want.items() if 3 <= len(names(s)) <= 9}
    while left:
        w = max(has, key=lambda w: sum(left.get(g, 0) for g in has[w]))
        if not any(g in left for g in has[w]):
            break
        chosen.append(w)
        for g in has[w]:
            left.pop(g, None)
    r, audio, times, sounds = SampleRecorder(tag), {}, {}, {}
    for w in chosen:
        symbols = [c for c in unicodedata.normalize("NFD", said[w]) if c in r.known] + ["."]
        r.set(.2, 1.1)
        a, t = r.middle(symbols)
        t = r.mouth(t)
        s = phones("".join(symbols[:-1]))
        if len(s) == len(t):
            n = round(len(a) * RATE / r.rate)
            audio["+" + w] = np.interp(np.arange(n) * r.rate / RATE, np.arange(len(a)), a).astype("f4")
            times["+" + w], sounds["+" + w] = t, s
    print(f"  {len(audio)} more words recorded for pairs no word had")
    return audio, times, sounds


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("tag")
    parser.add_argument("--want", type=Path, required=True)
    parser.add_argument("--seconds", type=float, default=300)
    parser.add_argument("--extra", action="store_true", help="record more words for pairs of sounds the list lacks (needs READER_VOICES)")
    parser.add_argument("--keep", help="a file for the edges found, so that another try is quick")
    options = parser.parse_args()
    folder = RECORDINGS / options.tag
    index = json.loads((folder / "index.json").read_text(encoding="utf-8"))
    sounds = {k: phones(v["spoken"]) for k, v in index.items() if re.fullmatch(r"[^\W\d_]+~\d+", k)}
    plain = lambda p: unicodedata.normalize("NFD", p).replace("ː", "").replace("ᵻ", "ɪ")
    sounds = {k: s for k, s in sounds.items() if s and [plain(p) for p, _ in s] == [plain(t[0]) for t in index[k]["times"]]}

    def load(k):
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(folder / f"{index[k]['stamp']}.mp3"), "-f", "s16le", "-ar", str(RATE),
                              "-ac", "1", "-"], capture_output=True, check=True).stdout
        return k, np.frombuffer(raw, np.int16).astype("f4") / 32768

    with ThreadPoolExecutor(6) as pool:
        audio = dict(pool.map(load, sounds))
    print(options.tag, len(audio), "recorded words")
    want = json.loads(options.want.read_text(encoding="utf-8"))
    times = {k: [[t[0], t[1], t[2]] for t in index[k]["times"]] for k in audio}
    if options.extra:
        more = extra(options.tag, {k: [[p, s] for p, s in v] + [[]] for k, v in sounds.items()}, want)
        # A decoder adds this much to an MP3. The new recordings were never MP3s.
        audio |= {k: np.concatenate([np.zeros(ms(46), "f4"), a]) for k, a in more[0].items()}
        times |= more[1]
        sounds |= more[2]
    kept = options.keep and Path(options.keep)
    if kept and kept.exists():
        rows = json.loads(kept.read_text(encoding="utf-8"))
    else:
        at, F = edges(audio, times), bands(24, 1024, 9000)
        rows = {k: describe(audio[k], sounds[k], at[k], F) for k in audio}
        if kept:
            kept.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
    clips = {}
    # A click whose place is known: browsers add between 0 and 50 ms to the start of an MP3, and pieces.js measures how much.
    click = np.zeros(ms(300), "f4")
    click[ms(150):ms(151)] = .9
    clips["click"] = (mp3(click, RATE), [], None)
    chosen, silence = choose(rows, want, options.seconds), np.zeros(ms(30), "f4")
    for n in range(0, len(chosen), GROUP):  # several words in one MP3: a short MP3 is mostly padding
        parts, found, at_ms = [np.zeros(ms(60), "f4")], [], 60
        for k in chosen[n:n + GROUP]:
            r = rows[k]
            start, end = max(0, r[0][2] - 30), r[-1][0] + 40
            data, move = audio[k][ms(start):ms(end)], at_ms - start
            found.append([x[:2] + [x[2] + move, x[3] + move] + x[4:] for x in r[:-1]] + [[r[-1][0] + move]])
            parts += [data, silence]
            at_ms += (len(data) + len(silence)) * 1000 / RATE
        found = [[[round(v) if isinstance(v, float) else v for v in x] for x in w] for w in found]
        clips[str(n // GROUP)] = (mp3(np.concatenate(parts + [np.zeros(ms(60), "f4")]), RATE), found, None)
    print(f"  {write_audio(folder / 'pieces.bin', clips) / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
