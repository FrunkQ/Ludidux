"""Random-play Gin Rummy games from OpenSpiel, one JSON object per line, for
move-by-move comparison with packs/gin-rummy (tools/openspiel/compare-gin.ts).
   pip install open_spiel
   python3 tools/openspiel/gin_trajectories.py --games 1000 --seed 1 > /tmp/gin.jsonl"""
import argparse, functools, itertools, json, random
import pyspiel

ap = argparse.ArgumentParser()
ap.add_argument("--games", type=int, default=100)
ap.add_argument("--seed", type=int, default=1)
ap.add_argument("--knocky", action="store_true", help="knock whenever allowed (covers knocking, layoffs and scoring)")
ap.add_argument("--greedy", action="store_true", help="draw and discard to lower deadwood, knock when allowed (many knocks, undercuts, layoffs)")
ap.add_argument("--gin", action="store_true", help="like --greedy but knock only with no deadwood (gin hands and gin bonus)")
args = ap.parse_args()
game = pyspiel.load_game("gin_rummy")
rng = random.Random(args.seed)


def val(c):
    return min(10, c % 13 + 1)


def melds_of(cards):
    out = []
    for r in range(13):
        same = sorted(c for c in cards if c % 13 == r)
        for k in (3, 4):
            out += [frozenset(m) for m in itertools.combinations(same, k)]
    for su in range(4):
        for lo in range(13):
            for hi in range(lo + 3, 14):
                run = [su * 13 + r for r in range(lo, hi)]
                if all(c in cards for c in run):
                    out.append(frozenset(run))
    return out


def min_dw(cards):
    cards = frozenset(cards)
    ms = melds_of(cards)

    @functools.lru_cache(None)
    def go(rem):
        best = sum(val(c) for c in rem)
        for m in ms:
            if m <= rem:
                best = min(best, go(rem - m))
        return best

    return go(cards)


def best_discard(hand, keep=None):
    """Card to throw that leaves the least deadwood (ties: highest value); never `keep`."""
    opts = [c for c in hand if c != keep]
    return min(opts, key=lambda c: (min_dw(hand - {c}), -val(c), c))


def cards_of(text):
    return frozenset("scdh".index(text[i + 1]) * 13 + "A23456789TJQK".index(text[i]) for i in range(0, len(text), 2))


def smart(legal, p, hands, up, names):
    """A deadwood-lowering player (OpenSpiel actions: 0-51 cards, 52 upcard, 53 stock, 54 pass, 55 knock, 56+ melds)."""
    hand = hands[p]
    if 52 in legal and up is not None:
        now = min_dw(hand)
        after = min_dw(hand | {up} - {best_discard(hand | {up}, keep=up)})
        if after < now:
            return 52
        return 53 if 53 in legal else 54
    cards = [a for a in legal if a < 52]
    if 55 in legal:
        c = best_discard(hand)
        if not args.gin or min_dw(hand - {c}) == 0:
            return 55
    if cards:
        return min(cards, key=lambda c: (min_dw(hand - {c}) if c in hand else 99, -val(c), c))
    melds = [a for a in legal if a >= 56]
    if melds:
        # Lay melds that belong to a least-deadwood arrangement of the hand.
        good = [a for a in melds if cards_of(names[a]) <= hand and min_dw(hand - cards_of(names[a])) == min_dw(hand)]
        if good:
            return good[0]
        return 54 if 54 in legal else rng.choice(melds)
    return rng.choice(legal)


def act(s, a):
    return s.action_to_string(s.current_player(), a).split("Action: ", 1)[1]


for g in range(args.games):
    s = game.new_initial_state()
    deal, steps = [], []
    hands, up, drawer = [set(), set()], None, None
    while not s.is_terminal():
        if s.is_chance_node():
            a = rng.choice([o for o, _ in s.chance_outcomes()])
            if len(deal) < 21:
                deal.append(a)
                if len(deal) == 21:
                    hands, up = [set(deal[:10]), set(deal[10:20])], deal[20]
            else:
                steps.append({"chance": a})
                hands[drawer].add(a)
            s.apply_action(a)
            continue
        legal = s.legal_actions()
        p = s.current_player()
        a = rng.choice(legal)
        if args.knocky and pyspiel.gin_rummy.KNOCK_ACTION in legal:
            a = pyspiel.gin_rummy.KNOCK_ACTION
        if (args.greedy or args.gin) and rng.random() > 0.05:
            a = smart(legal, p, hands, up, {x: act(s, x) for x in legal})
        if a == 52:
            hands[p].add(up)
            up = None
        elif a == 53:
            drawer = p
        elif a < 52 and a in hands[p]:
            hands[p].discard(a)
            up = a
        elif a >= 56:
            hands[p] -= cards_of(act(s, a))
        steps.append({"p": s.current_player(), "legal": sorted(act(s, x) for x in legal), "a": act(s, a)})
        s.apply_action(a)
    print(json.dumps({"game": g, "deal": deal, "steps": steps, "returns": s.returns()}))
