# Hearts (one hand, four players)

A rules text written for Ludidux. Hearts is a traditional trick-taking game;
this is the common four-player form, one hand, stated exactly so it can be
encoded and checked. The rule refs in `packs/hearts-trick` point at these
section headings.

## Cards and deal

Four players use one standard 52-card deck with no jokers. Aces are high. The
deck is shuffled and each player is dealt thirteen cards.

## Passing

Each player chooses three cards from their hand and passes them face down to
the player on their left. All players choose before any passed cards are
picked up.

## Tricks

The player holding the two of clubs leads it to the first trick. Play goes
clockwise; each player plays one card.

1. You must follow the suit that was led if you can. If you cannot, you may
   play any card.
2. On the first trick, a player who cannot follow suit may not play a heart or
   the queen of spades, unless they hold nothing else.
3. Hearts may not be led until a heart has been played to an earlier trick
   (hearts are broken), unless the leader holds only hearts.
4. The highest card of the suit led wins the trick. The winner takes the cards
   and leads the next trick.

## Scoring

After all thirteen tricks, each player scores 1 penalty point for each heart
they took and 13 for the queen of spades.

Shooting the moon: a player who took all thirteen hearts and the queen of
spades scores 0, and every other player scores 26.

The player or players with the fewest penalty points win.
