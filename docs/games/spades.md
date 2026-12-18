# Spades (one hand)

A rules text written for Ludidux. Spades is a partnership trick-taking game
with bidding where spades are always trumps; this is one hand of a common form,
stated exactly so it can be encoded and checked. The rule refs in
`packs/spade-trumps` point at these section headings.

## Players and deal

Four players in two partnerships: the first and third player against the
second and fourth. One standard deck, aces high, thirteen cards each.

## Bidding

Starting with the first player and going clockwise, each player bids the
number of tricks they expect to take, from 0 to 13. A bid of 0 is "nil": the
player promises to take no tricks at all. A partnership's contract is the sum
of its two bids.

## Tricks

Spades are always trumps. The first player leads to the first trick. Follow
suit if you can; otherwise play any card. Spades may not be led until a spade
has been played to an earlier trick (spades are broken), unless the leader
holds only spades. The highest spade wins, or if no spade was played, the
highest card of the suit led. The winner leads next.

## Scoring

Count the tricks each partnership took (both partners together, including a
nil bidder's tricks).

1. If a partnership took at least its contract, it scores 10 points for each
   trick of the contract, plus 1 point for each extra trick.
2. If it took fewer, it loses 10 points for each trick of the contract.
3. Each nil bid scores 100 points for the partnership if the nil bidder took
   no tricks, or loses 100 if they took any.

The partnership with the higher score wins the hand; equal scores share it.
