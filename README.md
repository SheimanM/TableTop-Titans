# TableTop Titans

A two-lane mix of real-time strategy and MOBA, in Three.js, for 2v2 or 4v4. Play alone
against computer players, or with friends by room code.
Drag a box around your workers, or click one, and right-click a resource or a place to send them; after that you control your warden again.
Teams share their sight, fog covers the rest, and tall grass blocks sight for anyone outside it.
Gather from small resources that run out and large ones that never do, build in the small stone circles, send soldiers down the lanes in waves that set out at the same moment for everyone (or hold yours back for a bigger one), improve your barracks for bigger squads and armies, claim the wizard towers halfway, capture mercenary camps to hire the three kinds of mercenaries you chose on the start screen (each camp has three hires that your team shares and that come on top of your army limit, and they all come back together after a while; hired mercenaries join the next wave, or march at once for more gold), raider camps and gold forts in the jungle, kill the boss at the center for a gem (an ogre, a mystic whelp and a gilded dragon take turns), dress your warden at the shop in your fountain (head, chest, legs, feet, main hand and off hand, each with upgrade paths that lock as you choose), drink a health and a mana potion that fill up again by themselves, spend gems on kits that make a tower stronger, level up your warden's four abilities and destroy the enemy keep.

## Play

Open the published page, or double-click the page that `npm run build:file` makes. Nothing needs installing.

## Play with friends

1. Everyone opens the game page.
2. One person chooses **Create a room** and shares the code or the invite link. The others type the code and join.
3. Pick sides. The host can turn off **Fill empty places with computer players** to leave them empty, or **Remove** someone who shouldn't be there.

The match begins once everyone's loading bar is full. Someone who gets stuck for ten seconds, or needs longer than a minute, joins as soon as they are ready.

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
- `npm run build` makes the page to publish, `dist/index.html`, with the 3D models as files next to it, so browsers only fetch those they need. It doesn't work with a double-click
- `npm run build:file` makes `one-file/index.html`, one large page with everything in it, for a double-click
- After changing a model of a warden or mercenary, run `node tools/portraits.mjs` for their picture on the menu
- Every push to `main` runs the tests and publishes the page with GitHub Pages

## Where things are

- `src/sim/` holds the rules. It never touches graphics, so the same match can run in several browsers at once.
  - `balance.ts`: speeds, health, costs, counters and every other number to tune
  - Mercenaries are in `balance.ts` too: `MERCS` lists all twelve, `SOLDIERS` has their numbers and prices, and `KNACKS` what each does besides striking. Whoever `flies` can only be hurt by towers, wardens who fight from afar and those with `flak`, see `reaches` in `game.ts`; whoever `razes` attacks nothing but buildings. A new one needs those, plus a model in `src/assets/` and a line in `LOOKS` in `src/view/troops.ts`. Those on two legs borrow the footman's moves for standing, running and falling
  - `POTIONS` and `TOWER_KIT` (the consumable) are there as well
  - `gear.ts`: everything a warden can wear: `TREES` (the upgrade paths of each place in `BODY`), what each item gives, its price in gold and its traits. At each step an item goes on alone or merges with another of its tier, and that closes the other paths. Selling gives back half (`SELLS_FOR`). A new item also needs a picture in `src/view/items.ts`
  - `wardens.ts`: the 20 playable wardens as plain data: health, attacks and what their four abilities do. Each ability is instant, channeled, a buff or a debuff, and `takes` says how long the warden is busy with it: nothing but death cuts it short and no other ability can start meanwhile. A new one needs an entry here, a model in `src/assets/` and its moves in `src/view/troops.ts`
  - `ideas.ts`: what makes the wardens' abilities differ, on top of `wardens.ts`: changed abilities, ranges and casting times. `today.ts` turns it all on, and every page that plays matches imports it first
  - `scaling.ts`: kinds of damage. Says for each warden whether they are about physical damage, magical damage or both, how much armor and magic resistance they have, and which share of their bonus attack damage and ability power each ability does on top. Soldiers and mercenaries do true damage
  - `spells.ts`: how abilities work: who is hit, what flies, what lies on the ground, summons and lasting effects
  - `layout.ts`: the shape of the map, drawn in text, plus where everything stands. Edit this to change the map
  - `map.ts`: turns the layout into both halves of the battlefield. `SCALE` sets its size
  - `nav.ts`: path finding
  - `bodies.ts`: enemies are solid, and the way round them
  - `sight.ts`: what each team sees, and what tall grass hides
  - `game.ts`: what happens each tick
  - `bot.ts`: the computer players. They give the same orders a person can
- `src/net/` connects friends: `room.ts` (seats, and keeping every copy of a match the same), `check.ts` (what is let in from other browsers) and `peer.ts` (finding and reaching each other)
- `src/view/` draws the game: `models.ts` (shapes), `buildings.ts` (every building, put together from the pieces in `shapes.ts`), `knacks.ts` (what they throw, breathe and leave behind), `loadout.ts` (the box where you choose your three), `forts.ts` (the palisade forts), `troops.ts` (the real 3D models of the workers, soldiers, mercenaries, camp monsters, bosses and wardens, and which moves they play), `toil.ts` (the tools, loads and moves of the workers), `fire.ts` (flames and burning bodies), `cracks.ts` (ground that splits open), `brawler.ts` (thrown axes, blood, slashes and red skin), `shop.ts` (the stall in each fountain), `items.ts` (pictures of the items), `terrain.ts` (the board), `scene.ts` (3D view), `hud.ts` (panels and minimap), `arrange.ts` (moves and scales the panels by hand, only in a game opened from this computer), `menu.ts` (start, room and loading screens), `lane.ts` (the battle behind the menu), `assets.ts` (brings the 3D models, which aren't part of the script), `cast.ts` (who can turn up in a match: only they are loaded), `painter.ts` and `paint.ts` (the ground, painted in the background while the menu is open), `rehearse.ts` (draws everyone in the match once, so nothing stutters later), `loading.ts` (what happens behind the loading screen)
- `src/main.ts` handles mouse, keyboard and the game loop
- `stress/` is the stress test: far more wardens, soldiers and spells than a match can hold, with the minimum, maximum and average frame rate. `logs.ts` adds where each frame's time goes, what an online match sends, and a connection test between two computers. It is published at `/stress/` next to the game. `npm run build` puts it in `dist/stress/index.html`

## Looks

The colors, frames and fonts of the menus and the HUD come from one file in `src/view/looks/`. There are eleven; `src/view/look.css` names the one in use. To change it, put another file's name there and build again.
