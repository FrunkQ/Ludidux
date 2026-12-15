# Phase 1 gate: 1,000 games per player count

Run on 15 Dec 2026 with `npm run referee -- --games 1000` (random-legal bots). Every invariant (conservation, bounds, progress, termination, secrecy for every seat and the table, determinism by full replay, legality, ending) was checked on every step of every game. Result: 12,000 games, zero failures. Every rule in both packs fired.

```
ldx.eight-ranks 0.1.0  2 seats  1000 games  random bots  26.9s  PASS
  answers per game 88.7 (34-170), turns 45.6 (16-91)
  wins by seat s1 48.8%, s2 51.3%; ties 0.1%
ldx.eight-ranks 0.1.0  3 seats  1000 games  random bots  40.7s  PASS
  answers per game 146 (48-245), turns 73.9 (27-123)
  wins by seat s1 33.4%, s2 33.7%, s3 32.9%; ties 0.0%
ldx.eight-ranks 0.1.0  4 seats  1000 games  random bots  50.9s  PASS
  answers per game 164.3 (56-257), turns 81.8 (30-127)
  wins by seat s1 25.8%, s2 24.1%, s3 26.2%, s4 24.0%; ties 0.1%
ldx.hundred-four 0.1.0  2 seats  1000 games  random bots  67.1s  PASS
  answers per game 137.5 (69-213), turns 115 (60-180)
  wins by seat s1 49.8%, s2 50.7%; ties 0.5%
ldx.hundred-four 0.1.0  3 seats  1000 games  random bots  90.6s  PASS
  answers per game 160.7 (67-247), turns 136.6 (60-210)
  wins by seat s1 32.6%, s2 37.0%, s3 32.7%; ties 2.3%
ldx.hundred-four 0.1.0  4 seats  1000 games  random bots  120.6s  PASS
  answers per game 185.4 (89-280), turns 160.4 (80-240)
  wins by seat s1 24.2%, s2 26.1%, s3 25.5%, s4 27.7%; ties 3.3%
ldx.hundred-four 0.1.0  5 seats  1000 games  random bots  158.1s  PASS
  answers per game 212.4 (111-289), turns 186.5 (100-250)
  wins by seat s1 23.2%, s2 21.1%, s3 18.7%, s4 22.4%, s5 17.6%; ties 3.0%
ldx.hundred-four 0.1.0  6 seats  1000 games  random bots  179.5s  PASS
  answers per game 235.5 (130-340), turns 209.5 (120-300)
  wins by seat s1 17.6%, s2 16.7%, s3 16.3%, s4 18.6%, s5 14.9%, s6 19.3%; ties 3.3%
ldx.hundred-four 0.1.0  7 seats  1000 games  random bots  228.9s  PASS
  answers per game 263.2 (151-395), turns 236.6 (140-350)
  wins by seat s1 14.9%, s2 14.2%, s3 16.0%, s4 16.0%, s5 13.7%, s6 15.2%, s7 15.0%; ties 4.9%
ldx.hundred-four 0.1.0  8 seats  1000 games  random bots  272.9s  PASS
  answers per game 282.2 (173-358), turns 256.2 (160-320)
  wins by seat s1 13.0%, s2 13.0%, s3 13.0%, s4 12.8%, s5 12.7%, s6 12.2%, s7 13.2%, s8 14.2%; ties 3.9%
ldx.hundred-four 0.1.0  9 seats  1000 games  random bots  310.9s  PASS
  answers per game 305.3 (193-399), turns 279.3 (180-360)
  wins by seat s1 11.7%, s2 11.9%, s3 9.8%, s4 13.7%, s5 12.4%, s6 11.0%, s7 13.1%, s8 10.6%, s9 11.1%; ties 5.1%
ldx.hundred-four 0.1.0  10 seats  1000 games  random bots  357.3s  PASS
  answers per game 327.9 (213-439), turns 302.1 (200-400)
  wins by seat s1 9.9%, s2 11.7%, s3 9.3%, s4 11.1%, s5 12.1%, s6 9.4%, s7 10.3%, s8 10.3%, s9 10.6%, s10 9.8%; ties 4.4%
```
