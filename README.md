# Catan Table

A static, GitHub Pages-ready multiplayer Catan-style board game. Games run in the browser; online rooms use peer-to-peer connections, with the host browser applying and sharing game actions.

## Play

Open the deployed site in a modern browser. Start a practice table with bots, or host a private room and share its invite link or room code. The site does not require a game server or account, but peer-to-peer connections may be blocked by some networks. A hosted room remains dependent on its host's browser connection.

GitHub Pages deploys from `main` through `.github/workflows/deploy.yml`.

## Implemented features

- Core play: setup, production, ports, robber, discards, player and bank trades, development cards, longest road, largest army, and victory scoring.
- Local practice bots, bot replacement for dropped seats, and bot-versus-bot simulations.
- 5–6 player paired action turns and an experimental 7–8 player mode with larger banks, decks, and a one-build between-turn phase. The 7–8 rules are a house variant, not official CATAN rules.
- Seafarers mechanics currently include ships, ship movement, gold fields, a pirate, island discovery, and a generated archipelago board. The official scenario boards and all scenario-specific objectives are not implemented.
- Cities & Knights mechanics currently include the setup city, commodities, city improvements and metropolises, knights, city walls, barbarian attacks, and progress cards. Tied defense rewards, out-of-turn progress-card hand limits, and stronger-knight displacement with forced relocation are enforced; active knights can chase the robber only after the first barbarian attack; some expansion combinations remain in progress.
- Traders & Barbarians' five scenarios are playable as procedural adaptations: Fishermen of Catan, Rivers of Catan, The Caravans, Barbarian Attack, and Merchant Trains. Their printed layouts and some official expansion combinations are still incomplete. Merchant Trains has a watering hole, wagon voting, non-branching wagon trains, route scoring, building bonuses, and a 12-point target.
- The Caravans has a playable digital adaptation with generated oasis and camel routes, wool/grain voting, camel settlement bonuses, and doubled Longest Road segments on camel paths. Printed layouts, route merging, and some combination rules remain incomplete.
- Rivers of Catan has swamps, bridge sites, legal bridge building and Longest Route scoring, setup and river coin rewards, player/bank coin trades, twice-per-turn resource purchases, and Wealthiest/Poor scoring. Its river path is generated for the selected board and does not reproduce the printed scenario layout.
- Barbarian Attack is playable as a generated-map adaptation with its starting city, coastal attacks and conquest, gold trades, instant-use card deck, knight movement, prisoner battles, and 12-point target. It does not yet reproduce the printed map or official Cities & Knights/Seafarers combinations.
- Explorers & Pirates has generated adaptations for Land Ho!, Pirate Lairs, Fish for Catan, Spices for Catan, and a clearly labeled combined house variant. The later modes add crew teams, lair battles, fish hauls, spice villages and abilities, settler/crew/fish/spice storage and transshipping at harbor settlements, delivery at the Council's marked docks, wool-paid Swift Voyage boosts, and mission scoring. Printed mission layouts, exact official scoring details, and E&P combinations with Cities & Knights or Traders & Barbarians remain in progress.
- Teams and hidden-tile view, configurable house rules and timers, chat, spectators, local save/resume, action replays, sound, colorblind palette, and responsive layout.
- Custom map editor with shape and size controls, terrain, number, port settings, local map saves, JSON import/export, share links, and a balance estimate.
- Searchable rule summaries with official rulebook links. The app's summaries are written in original wording; they are not a copy of the full rulebooks.

## Still in progress

Expansion coverage is not complete yet. Seafarers' printed scenario objectives and maps, some advanced Cities & Knights interactions, official expansion combinations, exact printed Traders & Barbarians maps, public community-map browsing, and a dedicated shared online save service remain in progress. The game labels unsupported combinations and keeps generated scenario layouts distinct from official printed setups.

## Architecture

- `src/engine/board.js` builds and serializes hex boards.
- `src/engine/rules.js` registers composable rules modules and scenario metadata.
- `src/engine/game.js` owns game state, legal actions, and scoring.
- `src/engine/bots.js` chooses bot actions.
- `src/engine/simulation.js` runs bot-versus-bot balance batches.
- `src/engine/network.js` syncs host-authoritative games over PeerJS.
- `src/main.js` renders the table and setup tools.

This is an original fan-made implementation. It is not affiliated with or endorsed by CATAN GmbH.
