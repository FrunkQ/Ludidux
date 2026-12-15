# Phase 3 referee gate

Run on main after commit 966e727 (and the renderer commit after it), 15 Dec 2026: `npm run referee -- --pack <pack> --games 1000` for every pack, random bots, all invariants including the sealed-state check (every 25th step).

```
ldx.eight-ranks 0.1.0  2 seats  1000 games  random bots  44.4s  PASS
ldx.eight-ranks 0.1.0  3 seats  1000 games  random bots  73.7s  PASS
ldx.eight-ranks 0.1.0  4 seats  1000 games  random bots  82.6s  PASS
ldx.hundred-four 0.1.0  2 seats  1000 games  random bots  153.2s  PASS
ldx.hundred-four 0.1.0  3 seats  1000 games  random bots  198.8s  PASS
ldx.hundred-four 0.1.0  4 seats  1000 games  random bots  299.1s  PASS
ldx.hundred-four 0.1.0  5 seats  1000 games  random bots  432.9s  PASS
ldx.hundred-four 0.1.0  6 seats  1000 games  random bots  543.0s  PASS
ldx.hundred-four 0.1.0  7 seats  1000 games  random bots  701.9s  PASS
ldx.hundred-four 0.1.0  8 seats  1000 games  random bots  857.1s  PASS
ldx.hundred-four 0.1.0  9 seats  1000 games  random bots  1006.1s  PASS
ldx.hundred-four 0.1.0  10 seats  1000 games  random bots  1140.4s  PASS
ldx.seventeen-piles 0.1.0  2 seats  1000 games  random bots  616.1s  PASS
ldx.seventeen-piles 0.1.0  3 seats  1000 games  random bots  1074.8s  PASS
ldx.seventeen-piles 0.1.0  4 seats  1000 games  random bots  1419.6s  PASS
ldx.seventy-two-tiles 0.1.0  2 seats  1000 games  random bots  1052.4s  PASS
ldx.seventy-two-tiles 0.1.0  3 seats  1000 games  random bots  1177.2s  PASS
ldx.seventy-two-tiles 0.1.0  4 seats  1000 games  random bots  1305.0s  PASS
ldx.seventy-two-tiles 0.1.0  5 seats  1000 games  random bots  1323.0s  PASS
```

19 player counts, 19,000 games, 0 failures. Rules never fired in random play: only the cloister completion rule of ldx.seventy-two-tiles at some counts (random bots rarely surround a claimed cloister); it has its own scenario test.
