# Oh Hell

A rules text written for Ludidux. Oh Hell is a traditional trick-taking game
where you bid exactly how many tricks you will take; this is one common form,
stated exactly so it can be encoded and checked. The rule refs in
`packs/bid-exact` point at these section headings.

## Players and rounds

Three to seven players, one standard deck, aces high. A game is seven rounds.
In the first round each player gets seven cards, then six, and so on down to
one card in the seventh round. The first player deals the first round; the
deal passes to the left each round.

## Deal and trumps

The dealer shuffles all the cards and deals them one at a time clockwise,
starting with the player to the dealer's left, until everyone has the round's
number of cards. The next card of the stock is turned face up: its suit is
trumps for the round.

## Bidding

Starting with the player to the dealer's left and ending with the dealer, each
player bids how many tricks they will take, from zero up to the number of cards
in hand. The dealer may not make a bid that would make the total of all bids
equal to the number of cards in hand, so at least one player must miss.

## Tricks

The player to the dealer's left leads to the first trick. Follow suit if you
can; otherwise play any card. The highest trump wins, or if no trump was
played, the highest card of the suit led. The winner leads next.

## Scoring

A player who took exactly the number of tricks they bid scores 10 plus their
bid. Anyone else scores nothing for the round. After seven rounds the highest
total wins; tied players share the win.
