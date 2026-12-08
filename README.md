# Catan Table

A static, GitHub Pages-ready multiplayer board-game project. It includes a playable core-game loop, peer-to-peer room connections, bots, saved games, a JSON map editor, and a modular rules registry designed for combining scenarios.

## Run it

Open the deployed site in a modern browser, or serve this folder with any static web server. PeerJS is loaded from a CDN for room signaling. Create a room and share the room code, or use the invite link. The host browser owns the authoritative game state; other browsers send actions to the host over WebRTC. No accounts or game server are required. Network restrictions can prevent some peer-to-peer connections.

For GitHub Pages, push this folder to a repository, then choose **Settings → Pages → GitHub Actions**. The included workflow publishes the site after each push to `main`.

## What's playable

- Core setup, resource production, roads, settlements, cities, ports, robber, discards on seven, development cards, longest road, largest army, and victory points.
- Up to eight seats, larger radius-three boards for 7–8 players, larger resource and development-card banks, the 5–6 player special build phase, and a one-build between-turn phase for 7–8 player tables.
- Configurable easy / normal / hard bot seats, automatic bot takeover after a disconnect, a bot-vs-bot balance lab, room codes, invite links, reconnect-by-link, read-only spectators, table and team chat, trade offers, event log, and local save/resume.
- Optional fog-of-war view, teams, friendly robber, dice deck, early-seven protection, target score, trade ratio, discard limit, and turn timer settings.
- Map editor with terrain, number, and port edits; local map saves; JSON import/export; shareable map links; and a lightweight balance check.
- Rule modules for Core, Seafarers, Cities & Knights, Traders & Barbarians, Explorers & Pirates, Teams, and Fog. The registry and hooks are the extension points for scenario-specific rules. Core, teams, and fog are implemented to varying levels; the four expansion rule sets are scaffolds, and their full scenarios still need implementation.

## Architecture

- `src/engine/board.js` builds and serializes hex boards.
- `src/engine/rules.js` registers composable modules and scenario metadata.
- `src/engine/game.js` owns deterministic actions and core rules.
- `src/engine/bots.js` chooses bot actions by difficulty.
- `src/engine/simulation.js` runs repeatable bot-vs-bot balance batches.
- `src/engine/network.js` syncs host-authoritative games over PeerJS.
- `src/main.js` and `src/styles.css` render the responsive table and setup tools.

This is an original, fan-made implementation and is not affiliated with or endorsed by CATAN GmbH. Use of the name is descriptive. Expansion scenarios are represented as extension points and aren't a substitute for licensed expansion implementations.
