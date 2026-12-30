"""Layout for the /map page: essays grouped into cities by similarity, placed on a square world.

Similarity is TF-IDF cosine over each essay's words, plus a small bonus for sharing a
confidence tag or a language (with this few essays the words alone barely overlap).
Cities merge by average link until no pair is similar enough. Everything is deterministic,
so the map only changes when the essays do.
"""
import collections
import math
import re
import unicodedata

WORLD = 2400          # world is WORLD x WORLD map pixels; map.js draws the terrain
MERGE_AT = 0.115       # stop merging cities when the best pair scores below this
SAME_CONFIDENCE, SAME_LANG = 0.15, 0.1
STOP = set("""that this with from have will your about they them then than were what when which while
would could should there their these those into only also some more most very just like been being over
such each other ever even much many make made does done using used isso para como mais mas que com uma
por dos das nos nas pra voce esse essa esta este isto tudo todo toda quando onde porque pois sobre entre
ainda muito pode podem vai ser sao tem ter foi seu sua seus suas ele ela eles elas meu minha mesmo bem
tipo""".split())
TOWN = [("Home", "/"), ("Essays", "/essays"), ("About", "/about")]


def words(text: str) -> list[str]:
    text = unicodedata.normalize("NFKD", text.lower()).encode("ascii", "ignore").decode()
    return [w for w in re.findall(r"[a-z]{4,}", text) if w not in STOP]


def vectors(essays: list[dict]) -> dict[str, dict[str, float]]:
    docs = {e["slug"]: words(e["title"] + " " + e["body"]) or ["empty"] for e in essays}
    df = collections.Counter(w for ws in docs.values() for w in set(ws))
    out = {}
    for slug, ws in docs.items():
        tf = collections.Counter(ws)
        v = {w: c / len(ws) * math.log(1 + len(docs) / df[w]) for w, c in tf.items()}
        norm = math.sqrt(sum(x * x for x in v.values())) or 1
        out[slug] = {w: x / norm for w, x in v.items()}
    return out


def similarity(a: dict, b: dict, vecs: dict) -> float:
    va, vb = vecs[a["slug"]], vecs[b["slug"]]
    score = sum(x * vb.get(w, 0) for w, x in va.items())
    score += SAME_CONFIDENCE * (a["confidence"] == b["confidence"])
    return score + SAME_LANG * (a.get("lang", "en") == b.get("lang", "en"))


def group(essays: list[dict], vecs: dict) -> list[list[dict]]:
    """Average-link clustering: keep merging the most similar pair of cities."""
    cities = [[e] for e in sorted(essays, key=lambda e: e["slug"])]
    while len(cities) > 1:
        pairs = ((sum(similarity(a, b, vecs) for a in x for b in y) / (len(x) * len(y)), i, j)
                 for i, x in enumerate(cities) for j, y in enumerate(cities) if i < j)
        best, i, j = max(pairs)
        if best < MERGE_AT:
            break
        cities[i] += cities.pop(j)
    return cities


def city_name(city: list[dict], vecs: dict) -> str:
    total = collections.Counter()
    for e in city:
        total.update(vecs[e["slug"]])
    return total.most_common(1)[0][0].upper()


def ring(cx: float, cy: float, n: int, radius: float, turn: float) -> list[tuple[int, int]]:
    if n == 1:
        return [(round(cx), round(cy))]
    return [(round(cx + radius * math.cos(turn + 2 * math.pi * k / n)),
             round(cy + radius * math.sin(turn + 2 * math.pi * k / n))) for k in range(n)]


def layout(essays: list[dict]) -> dict:
    """Everything map.js needs: town, cities and one place per page, in world coordinates."""
    vecs, mid = vectors(essays), WORLD / 2
    places = [{"id": "", "title": name, "href": href, "city": "TONIO", "x": x, "y": y}
              for (name, href), (x, y) in zip(TOWN, ring(mid, mid, len(TOWN), 90, -math.pi / 2))]
    cities = [{"name": "TONIO", "x": mid, "y": mid}]
    for k, city in enumerate(group(essays, vecs)):
        angle = k * 2.39996 - math.pi / 3                      # golden angle: cities never line up
        radius = 520 + 170 * (k % 2)
        cx, cy = mid + radius * math.cos(angle), mid + radius * math.sin(angle)
        name = city_name(city, vecs)
        cities.append({"name": name, "x": round(cx), "y": round(cy)})
        for e, (x, y) in zip(city, ring(cx, cy, len(city), 46 + 12 * len(city), angle)):
            places.append({"id": e["id"], "title": e["title"], "href": f'/essays/{e["slug"]}',
                           "conf": e["confidence"], "city": name, "x": x, "y": y})
    return {"world": WORLD, "seed": 7359, "cities": cities, "places": places}
