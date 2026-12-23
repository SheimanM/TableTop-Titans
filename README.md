# TableTop Titans

A two-lane 2v2 mix of real-time strategy and MOBA, in Three.js. Play alone
against computer players, or with up to three friends by room code. The shapes are placeholders for now.
Teams share their sight, fog covers the rest, and tall bushes hide heroes.
Gather, build, send soldiers down the lanes, level up your hero's four spells and destroy the enemy keep.

## Play

Open the published page, or double-click a built `index.html`. Nothing needs installing.

## Play with friends

1. Everyone opens the game page.
2. One person chooses **Create a room** and shares the code or the invite link. The others type the code and join.
3. Pick sides. The host can turn off **Fill empty places with computer players** to leave them empty, or **Remove** someone who shouldn't be there.

The host's browser runs the match, so the match ends if the host closes the page. Friends who lose their connection can
join again with the same code. Browsers connect to each other directly, which means players in a room can see each
other's network address. The free [PeerJS](https://peerjs.com) service is only used to find a room by its code.
Nothing a player's browser sends is trusted: the host checks every order and limits how much anyone can send. The host's own
copy decides what happens, though, and every browser holds the whole match, so someone with an altered copy could see
through the fog. Only join rooms of people you know.

## Change the game

With [Node.js](https://nodejs.org) 22.12 or newer:

- `npm install` once, then `npm run dev` to play while you edit
- `npm test` checks the rules
- `npm run build` makes a new playable `dist/index.html`.
- Every push to `main` runs the tests and publishes the page with GitHub Pages

## Where things are

- `src/sim/` holds the rules. It never touches graphics, so the same match can run in several browsers at once.
  - `balance.ts`: speeds, health, costs, counters, spells and every other number to tune
  - `layout.ts`: the shape of the map, drawn in text, plus where everything stands. Edit this to change the map
  - `map.ts`: turns the layout into both halves of the battlefield. `SCALE` sets its size
  - `nav.ts`: path finding
  - `sight.ts`: what each team sees, and who the bushes hide
  - `game.ts`: what happens each tick
  - `bot.ts`: the computer players. They give the same orders a person can
- `src/net/` connects friends: `room.ts` (seats, and keeping every copy of a match the same), `check.ts` (what is let in from other browsers) and `peer.ts` (finding and reaching each other)
- `src/view/` draws the game: `models.ts` (shapes), `terrain.ts` (the board), `scene.ts` (3D view), `hud.ts` (panels and minimap), `menu.ts` (start and room screens)
- `src/main.ts` handles mouse, keyboard and the game loop
