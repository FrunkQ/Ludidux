# Whist (one hand)

A rules text written for Ludidux. Whist is the traditional four-player
partnership trick-taking game; this is one hand of plain English whist, stated
exactly so it can be encoded and checked. The rule refs in
`packs/partner-tricks` point at these section headings.

## Players and deal

Four players in two partnerships: the first and third player against the
second and fourth, partners sitting opposite. One standard deck, aces high.
The fourth player deals all 52 cards one at a time, starting with the first
player, so everyone has thirteen.

## Trumps

The last card dealt (the dealer's thirteenth) is turned face up for all to
see: its suit is trumps for the hand. It stays in the dealer's hand.

## Tricks

The first player leads to the first trick. Each player in turn clockwise plays
one card, following the suit led if they can; otherwise they may play any card,
a trump or not. The highest trump wins the trick, or if no trump was played,
the highest card of the suit led. The winner leads the next trick.

## Scoring

After thirteen tricks, the partnership that took more tricks wins the hand and
scores one point for each trick over six. (Thirteen is odd, so there is always
a winner.)
