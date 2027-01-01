"""How fast a word was said, against the usual length of its sounds in the same pack.

    python tools/pace.py TAG ...     lists the most rushed recordings

A voice now and then rattles off a word: "exclamation" once took a third of a
second. 1.0 is the usual pace; below RUSHED a word is hard to follow.
"""
from __future__ import annotations

import collections
import json
import statistics
import sys

RUSHED = .72


def usual(index: dict):
    """A function from a word's timings to its pace, learned from the recordings of a pack."""
    words = [e["times"] for n, e in index.items() if not n.startswith(("passage:", "say:")) and e.get("times")]
    if len(words) < 300:
        return lambda times: 1.0
    sounds, sizes = collections.defaultdict(list), collections.defaultdict(list)
    for times in words:
        for i, (sound, start, end) in enumerate(times):
            sounds[sound, i == len(times) - 1].append(end - start)
    middle = {k: statistics.median(v) for k, v in sounds.items()}
    common = statistics.median(middle.values())
    raw = lambda times: (times[-1][2] - times[0][1]) / max(1, sum(middle.get((s, i == len(times) - 1), common) for i, (s, _, _) in enumerate(times)))
    for times in words:
        sizes[min(len(times), 14)].append(raw(times))
    size = {k: statistics.median(v) for k, v in sizes.items()}
    return lambda times: raw(times) / size.get(min(len(times), 14), 1)


if __name__ == "__main__":
    from common import RECORDINGS
    for tag in sys.argv[1:]:
        index = json.loads((RECORDINGS / tag / "index.json").read_text(encoding="utf-8"))
        pace = usual(index)
        rushed = sorted((round(pace(e["times"]), 2), n) for n, e in index.items() if "~" in n and not n.startswith(("passage:", "say:")) and pace(e["times"]) < RUSHED)
        print(tag, len(rushed), "rushed:", ", ".join(f"{n} {p}" for p, n in rushed))
