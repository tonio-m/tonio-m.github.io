"""How alike two essays are, used to pick each essay's neighbours in the home page town.

Similarity is TF-IDF cosine over each essay's words, plus a small bonus for sharing a
confidence tag or a language (with this few essays the words alone barely overlap).
"""
import collections
import math
import re
import unicodedata

SAME_CONFIDENCE, SAME_LANG = 0.15, 0.1
STOP = set("""that this with from have will your about they them then than were what when which while
would could should there their these those into only also some more most very just like been being over
such each other ever even much many make made does done using used isso para como mais mas que com uma
por dos das nos nas pra voce esse essa esta este isto tudo todo toda quando onde porque pois sobre entre
ainda muito pode podem vai ser sao tem ter foi seu sua seus suas ele ela eles elas meu minha mesmo bem
tipo""".split())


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
