"""Lays a small story out as a maze for a lesson. Used while writing a lesson, not in the build.

    python3 tools/maze_layout.py STORY.json     prints the "mazes" part of a maze step

STORY.json: {"id": "ch", "start": "s", "side": ["did", "and"], "parts": {"s": {"text": "He ran to a", "fork": ["shed", "ditch"]}, "shed": {"text": "shed. ..."}, ...}}
Every part is one maze, four tiles across. A part without "fork" is an end, and its name is the name of its picture.
side: words for the side paths, "after word:side word". They must make no sense there: read the list printed at the end.
The same story always gives the same maze.
"""
import json
import random
import sys

C = 4


def near(cell, rows):
    return [(cell[0] + a, cell[1] + b) for a, b in ((1, 0), (0, 1), (0, -1), (-1, 0)) if 0 <= cell[0] + a < rows and 0 <= cell[1] + b < C]


def way(n, exits, rows):
    path = [(0, random.randrange(C))]
    while len(path) < n:
        free = [c for c in near(path[-1], rows) if c not in path]
        if not free:
            return None
        free.sort(key=lambda c: (sum(x not in path for x in near(c, rows)), random.random()))  # rather fill a corner than leave it behind
        path.append(free[0] if random.random() < .6 else random.choice(free))
    free = [c for c in near(path[-1], rows) if c not in path]
    if len(free) < exits:
        return None
    return path, sorted(random.sample(free, exits), key=lambda c: c[1])


def lay(words, exits, side, want):
    rows, best = -(-(len(words) + exits + want) // C), None
    for _ in range(20000):
        made = way(len(words), exits, rows)
        if not made:
            continue
        path, out = made
        used, sides = set(path) | set(out), []
        spots = [i for i, w in enumerate(words[:-1]) if w in side]
        for i in random.sample(spots, len(spots)):
            free = [c for c in near(path[i], rows) if c not in used]
            if free and len(sides) < want and all(abs(i - j) > 1 for j, _ in sides):
                c = random.choice(free)
                used.add(c)
                sides.append((i, c))
        if best is None or len(sides) > len(best[2]):
            best = path, out, sides
    return rows, best


def main(story):
    random.seed(story["id"])
    side, mazes, parts = dict(x.split(":") for x in story["side"]), {}, story["parts"]
    key = lambda c: f"{c[0]},{c[1]}"
    for name, part in parts.items():
        words, ways = part["text"].split(), part.get("fork", [])
        rows, (path, out, sides) = lay(words, len(ways), side, part.get("sides", 3))
        maze = {"size": [rows, C], "start": key(path[0]), "at": {key(c): w for c, w in zip(path, words)}}
        roads = [">".join(map(key, path))]
        for c, to in zip(out, ways):
            maze["at"][key(c)] = parts[to]["text"].split()[0]
            maze.setdefault("go", {})[key(c)] = to
            roads.append(f"{key(path[-1])}>{key(c)}")
        for i, c in sides:
            maze["at"][key(c)] = side[words[i]]
            roads.append(f"{key(path[i])}>{key(c)}")
            print(f"{name}: {' '.join(words[max(0, i - 3):i + 1])} [{side[words[i]]}]", file=sys.stderr)
        maze["roads"] = " ".join(roads)
        if len(ways) > 1:
            maze["fork"] = key(path[-1])
        if not ways:
            maze |= {"end": name, "last": key(path[-1])}
        mazes[name] = maze
    return {"first": story["start"], "mazes": mazes}


if __name__ == "__main__":
    print(json.dumps(main(json.load(open(sys.argv[1], encoding="utf-8"))), ensure_ascii=False))
