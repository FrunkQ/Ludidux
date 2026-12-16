"""Random-play Gin Rummy games from OpenSpiel, one JSON object per line, for
move-by-move comparison with packs/gin-rummy (tools/openspiel/compare-gin.ts).
   pip install open_spiel
   python3 tools/openspiel/gin_trajectories.py --games 1000 --seed 1 > /tmp/gin.jsonl"""
import argparse, json, random
import pyspiel

ap = argparse.ArgumentParser()
ap.add_argument("--games", type=int, default=100)
ap.add_argument("--seed", type=int, default=1)
ap.add_argument("--knocky", action="store_true", help="knock whenever allowed (covers knocking, layoffs and scoring)")
args = ap.parse_args()
game = pyspiel.load_game("gin_rummy")
rng = random.Random(args.seed)


def act(s, a):
    return s.action_to_string(s.current_player(), a).split("Action: ", 1)[1]


for g in range(args.games):
    s = game.new_initial_state()
    deal, steps = [], []
    while not s.is_terminal():
        if s.is_chance_node():
            a = rng.choice([o for o, _ in s.chance_outcomes()])
            if len(deal) < 21:
                deal.append(a)
            else:
                steps.append({"chance": a})
            s.apply_action(a)
            continue
        legal = s.legal_actions()
        a = rng.choice(legal)
        if args.knocky and pyspiel.gin_rummy.KNOCK_ACTION in legal:
            a = pyspiel.gin_rummy.KNOCK_ACTION
        steps.append({"p": s.current_player(), "legal": sorted(act(s, x) for x in legal), "a": act(s, a)})
        s.apply_action(a)
    print(json.dumps({"game": g, "deal": deal, "steps": steps, "returns": s.returns()}))
