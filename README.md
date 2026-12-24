# TableTop Titans

A two-lane 2v2 mix of real-time strategy and MOBA, in Three.js. Play alone
against computer players, or with up to three friends by room code.
Drag a box around your workers, or click one, and right-click a resource or a place to send them; after that you control your warden again.
Teams share their sight, fog covers the rest, and tall grass blocks sight for anyone outside it.
Gather from small resources that run out and large ones that never do, build in the small stone circles, send soldiers down the lanes, claim the wizard towers halfway, capture mercenary camps, raider camps and gold forts in the jungle, kill the boss at the center for a gem, level up your warden's four abilities and destroy the enemy keep.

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
  - `balance.ts`: speeds, health, costs, counters and every other number to tune
  - `wardens.ts`: the 20 playable wardens as plain data: health, attacks and what their four abilities do. Each ability is instant, channeled, a buff or a debuff, and `takes` says how long the warden is busy with it: nothing but death cuts it short and no other ability can start meanwhile. A new one needs an entry here, a model in `src/assets/` and its moves in `src/view/troops.ts`
  - `spells.ts`: how abilities work: who is hit, what flies, what lies on the ground, summons and lasting effects
  - `layout.ts`: the shape of the map, drawn in text, plus where everything stands. Edit this to change the map
  - `map.ts`: turns the layout into both halves of the battlefield. `SCALE` sets its size
  - `nav.ts`: path finding
  - `sight.ts`: what each team sees, and what tall grass hides
  - `game.ts`: what happens each tick
  - `bot.ts`: the computer players. They give the same orders a person can
- `src/net/` connects friends: `room.ts` (seats, and keeping every copy of a match the same), `check.ts` (what is let in from other browsers) and `peer.ts` (finding and reaching each other)
- `src/view/` draws the game: `models.ts` (shapes), `forts.ts` (the palisade forts), `troops.ts` (the real 3D models of the foot soldiers and wardens, and which move each spell plays), `fire.ts` (flames and burning bodies), `cracks.ts` (ground that splits open), `brawler.ts` (thrown axes, blood, slashes and red skin), `terrain.ts` (the board), `scene.ts` (3D view), `hud.ts` (panels and minimap), `menu.ts` (start and room screens)
- `src/main.ts` handles mouse, keyboard and the game loop
- `stress/` is the stress test: far more wardens, soldiers and spells than a match can hold, with the minimum, maximum and average frame rate. It is published at `/stress/` next to the game. `npm run build` puts it in `dist/stress/index.html`
