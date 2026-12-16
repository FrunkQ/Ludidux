"""Reference values from OpenSpiel's gin_rummy utilities, for the Kit's rummy helpers.
   pip install open_spiel ; python3 tools/openspiel/rummy_vectors.py > packages/kit/src/modules/rummy.vectors.json"""
import json, random
from pyspiel import gin_rummy as gr

u = gr.GinRummyUtils(13, 4, 10)
IM = u.int_to_meld
rng = random.Random(7)
out = []
for i in range(400):
    # Draw from a narrow window of ranks so hands have plenty of melds.
    lo = rng.randrange(0, 8)
    pool = [s * 13 + r for s in range(4) for r in range(lo, lo + rng.choice([5, 6, 7, 13 - lo]))]
    pool = sorted(set(c for c in pool if c < 52))
    size = 11 if i % 2 else 10
    if len(pool) < size:
        pool = list(range(52))
    hand = sorted(rng.sample(pool, size))
    rec = {"hand": hand, "minDeadwood": u.min_deadwood(hand),
           "legalMelds": sorted(sorted(u.int_to_meld[m]) for m in u.legal_melds(hand, 10)),
           "legalMeldsAll": sorted(sorted(u.int_to_meld[m]) for m in u.legal_melds(hand, 98))}
    if size == 11:
        rec["knockDiscards"] = sorted(u.legal_discards(hand, 10))
    melds = [sorted(u.int_to_meld[m]) for m in u.legal_melds(hand, 98)][:3]
    if melds:
        prev = []
        lay = u.all_layoffs([u.meld_to_int(m) for m in melds], prev)
        rec["melds"] = melds
        rec["layoffs"] = sorted(lay)
        if lay:
            prev = [lay[0]]
            rec["prev"] = prev
            rec["layoffs2"] = sorted(u.all_layoffs([u.meld_to_int(m) for m in melds], prev))
    out.append(rec)
print(json.dumps(out))
