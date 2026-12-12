import { createGame, reduceGame, currentPlayer, legalRoads, legalBridges, legalShips, legalShipMoves, legalExplorerSettleVertices, legalExplorerStarterShipEdges, legalExplorerPirateTiles, legalExplorerPirateBattleShips, legalExplorerCouncilDockEdges, legalVertices, legalKnightVertices, legalKnightMoves, legalKnightRelocations, legalKnightRobberVertices, legalKnightPirateVertices, legalBarbarianKnightMoves, legalRobberTiles, legalRobberChaseTiles, legalPirateTiles, legalCamelPaths, canPay, COSTS, RESOURCES, COMMODITIES, RESOURCE_GLYPHS, getStructure, getWonderChoices } from "./engine/game.js?v=20261212k";
import { TERRAIN, TERRAIN_LABELS, RESOURCE_FOR_TERRAIN, RESOURCE_LABELS, createBoard, checkMapBalance, coordsForMap, mapForSharing, newEditorBoard } from "./engine/board.js?v=20261210i";
import { getRuleModules, EXTENSION_GROUPS } from "./engine/rules.js?v=20261212c";
import { RULEBOOK_SECTIONS, OFFICIAL_RULE_LINKS } from "./engine/rulebook.js?v=20261212c";
import { chooseBotAction } from "./engine/bots.js?v=20261212h";
import { runBotSimulation } from "./engine/simulation.js?v=20261212e";
import { PeerRoom, makeInviteUrl } from "./engine/network.js?v=20261210f";
import { legalWagonPlacements } from "./engine/scenarios/merchant-trains.js?v=20261210f";

const app = document.querySelector("#app");
const statusEl = document.querySelector("#table-status");
const TOASTS = document.querySelector("#toast-region");
const SAVE_KEY = "catan-table-save-v1";
const TABLES_KEY = "catan-table-saves-v1";
const TABLE_PREFIX = "catan-table-entry-v1:";
const MAPS_KEY = "catan-table-maps-v1";
const NAME_KEY = "catan-table-name-v1";
const MODULES_KEY = "catan-table-modules-v1";
const SETTINGS_KEY = "catan-table-settings-v1";
const BEGINNER_TILES = [
  ["forest", 11], ["pasture", 12], ["fields", 9], ["hills", 4], ["forest", 6], ["mountains", 5],
  ["pasture", 10], ["hills", 8], ["fields", 3], ["desert", null], ["forest", 11], ["mountains", 4], ["fields", 8],
  ["pasture", 10], ["hills", 5], ["forest", 9], ["mountains", 3], ["pasture", 6], ["fields", 2],
];
const TB_SCENARIOS = [["fishermen", "Fishermen of Catan"], ["rivers", "Rivers of Catan"], ["caravans", "The Caravans"], ["barbarian_attack", "Barbarian Attack"], ["merchant_trains", "Merchant Trains"]];

let playerName = new URLSearchParams(location.search).get("name") || localStorage.getItem(NAME_KEY) || "You";
let screen = "home";
let gameState = null;
let boardCamera = { zoom: 1, x: 0, y: 0 };
let boardDrag = null;
let ignoreNextBoardClick = false;
let expandedSidePanelKey = null;
let buildPanelOpen = false;
let localPlayerId = 0;
let spectatorMode = false;
let peerRoom = null;
let isOnlineHost = false;
let lobbySeats = 4;
let fillOpenSeatsWithBots = true;
let lobbyGuests = new Map();
function readSelectedExtensions() {
  try {
    const saved = JSON.parse(localStorage.getItem(MODULES_KEY) ?? "[]");
    const playable = new Set(getRuleModules().filter((module) => module.implementation !== "scaffold").map((module) => module.id));
    return new Set(["core", ...(Array.isArray(saved) ? saved : []).filter((id) => playable.has(id))]);
  } catch {
    return new Set(["core"]);
  }
}
let selectedExtensions = readSelectedExtensions();
let selectedMode = "random";
const DEFAULT_LOBBY_SETTINGS = { target: 10, targetCustomized: false, friendlyRobber: false, balancedDice: false, noEarlySevens: false, discardLimit: 7, tradeRatio: 4, turnTimer: 0, botDifficulty: "normal", setupVariant: "standard", tbScenario: "fishermen", epMission: "land_ho", seafarersScenario: "heading_new_shores" };
function readLobbySettings() {
  try { return { ...DEFAULT_LOBBY_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") }; }
  catch { return { ...DEFAULT_LOBBY_SETTINGS }; }
}
let lobbySettings = readLobbySettings();
let targetCustomized = Boolean(lobbySettings.targetCustomized);
if (!targetCustomized) lobbySettings.target = defaultTargetFor();
let buildMode = null;
let selectedShipEdge = null;
let selectedKnightSource = null;
let selectedBarbarianKnightEdge = null;
let robberChoice = "robber";
let modal = null;
let searchRules = "";
let editorMap = newEditorBoard();
let editorSelection = 0;
let maps = readJson(MAPS_KEY, []);
let soundOn = localStorage.getItem("catan-sound") !== "false";
let colorblind = localStorage.getItem("catan-colorblind") === "true";
let botTimer = null;
let turnTimeout = null;
let revealedBefore = new Set();
let lastFogViewer = null;
let turnTimerKey = "";
let chatTeamOnly = false;
let fogViewEnabled = false;
let queryMap = getMapFromUrl();
let replayViewing = false;
let replayLiveState = null;
let replayActions = [];
let replayIndex = 0;

function readJson(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function tableEntryKey(id) { return `${TABLE_PREFIX}${encodeURIComponent(id)}`; }
function savedTableList() {
  const entries = [];
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (key?.startsWith(TABLE_PREFIX)) {
      const entry = readJson(key, null);
      if (entry?.gameState && entry.id) entries.push(entry);
    }
  }
  if (entries.length) return entries.sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
  const raw = localStorage.getItem(TABLES_KEY);
  if (raw !== null) {
    const current = readJson(TABLES_KEY, []);
    const previousEntries = Array.isArray(current) ? current.filter((entry) => entry?.id && entry.gameState) : [];
    for (const entry of previousEntries) localStorage.setItem(tableEntryKey(entry.id), JSON.stringify(entry));
    return previousEntries.sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
  }
  const legacy = readJson(SAVE_KEY, null);
  if (!legacy?.gameState) return [];
  const id = legacy.roomCode ? `room:${legacy.roomCode}:seat:${legacy.localPlayerId ?? 0}` : `game:${legacy.gameState.gameId ?? "legacy"}`;
  const migrated = [{ ...legacy, id, label: legacy.roomCode ? `Room ${legacy.roomCode}` : "Saved practice game", savedAt: Date.now() }];
  localStorage.setItem(tableEntryKey(id), JSON.stringify(migrated[0]));
  localStorage.setItem(TABLES_KEY, JSON.stringify(migrated.map((entry) => entry.id)));
  return migrated;
}
function saveSnapshot(snapshot) {
  if (!snapshot?.gameState) return;
  const game = snapshot.gameState;
  const id = snapshot.roomCode ? `room:${snapshot.roomCode}:seat:${snapshot.localPlayerId ?? 0}` : `game:${game.gameId ?? Date.now()}`;
  const label = snapshot.roomCode ? `Room ${snapshot.roomCode} · ${snapshot.spectator ? "spectator" : `seat ${Number(snapshot.localPlayerId) + 1}`}` : `Practice · ${game.extensions?.filter((extension) => extension !== "core").join(", ") || "Core game"}`;
  const row = { ...snapshot, id, label, savedAt: Date.now() };
  localStorage.setItem(tableEntryKey(id), JSON.stringify(row));
  const tables = savedTableList();
  for (const stale of tables.slice(20)) localStorage.removeItem(tableEntryKey(stale.id));
  localStorage.setItem(TABLES_KEY, JSON.stringify(tables.slice(0, 20).map((entry) => entry.id)));
  localStorage.setItem(SAVE_KEY, JSON.stringify(snapshot));
}
function forgetSavedTable(id) {
  localStorage.removeItem(tableEntryKey(id));
  const tables = savedTableList();
  localStorage.setItem(TABLES_KEY, JSON.stringify(tables.map((entry) => entry.id)));
}
function escapeHtml(value) { return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char])); }
function setStatus(text) { statusEl.textContent = text; }
function toast(text, tone = "") {
  const el = document.createElement("div"); el.className = `toast ${tone}`; el.textContent = text; TOASTS.append(el); setTimeout(() => el.remove(), 3500);
}
function setName(value) { playerName = value.trim().slice(0, 24) || "You"; localStorage.setItem(NAME_KEY, playerName); const avatar = document.querySelector("#profile-button"); if (avatar) avatar.textContent = playerName.slice(0,1).toUpperCase(); }
function cssColor(playerId) { return gameState?.players?.[playerId]?.color || "#c9a25e"; }
function myPlayer() { return gameState?.players?.find((player) => player.id === localPlayerId); }
function goldChoiceAvailableCount(state, pending = state?.pendingGoldChoices?.[0]) {
  const inBank = RESOURCES.reduce((sum, resource) => sum + Math.max(0, state?.bank?.[resource] ?? 0), 0);
  return Math.min(pending?.count ?? 0, inBank);
}
function myTurn() { return !!gameState && gameState.currentPlayer === localPlayerId; }
function isHost() { return !peerRoom || peerRoom.isHost; }
function currentExtensions() { return [...selectedExtensions].filter((id) => id !== "core").concat("core"); }
function defaultTargetFor(extensions = selectedExtensions, scenario = lobbySettings.tbScenario, mission = lobbySettings.epMission, seafarersScenario = lobbySettings.seafarersScenario) {
  if (extensions.has("explorers_pirates")) return mission === "land_ho" ? 8 : mission === "pirate_lairs" ? 12 : mission === "explorers_pirates" ? 17 : 15;
  if (extensions.has("traders_barbarians") && scenario === "merchant_trains") return 12;
  if (extensions.has("traders_barbarians") && ["caravans", "barbarian_attack"].includes(scenario)) return 12;
  if (extensions.has("seafarers") && extensions.has("cities_knights")) return (({ heading_new_shores: 14, four_islands: 13, fog_islands: 12, through_desert: 14, forgotten_tribe: 13, cloth_for_catan: 14, wonders_of_catan: 10, new_world: 12 })[seafarersScenario] ?? 14) + 2;
  if (extensions.has("seafarers")) return ({ heading_new_shores: 14, four_islands: 13, fog_islands: 12, through_desert: 14, forgotten_tribe: 13, cloth_for_catan: 14, wonders_of_catan: 10, new_world: 12 })[seafarersScenario] ?? 14;
  if (extensions.has("cities_knights")) return 13;
  return 10;
}
function gameModeLabel() {
  const names = (gameState?.extensions ?? []).filter((id) => id !== "core").map((id) => getRuleModules().find((module) => module.id === id)?.name).filter(Boolean);
  const scenario = gameState?.expansions?.traders_barbarians?.scenario;
  if (scenario) names.push(TB_SCENARIOS.find(([id]) => id === scenario)?.[1] ?? scenario);
  const mission = gameState?.expansions?.explorers_pirates?.mission;
  if (mission) names.push(({ land_ho: "Land Ho!", pirate_lairs: "Pirate Lairs", fish_for_catan: "Fish for Catan", spices_for_catan: "Spices for Catan", explorers_pirates: "Explorers & Pirates" })[mission] ?? mission);
  if (gameState?.extensions?.includes("seafarers")) names.push(({ heading_new_shores: "Heading for New Shores", four_islands: "The Four Islands", fog_islands: "The Fog Islands", through_desert: "Through the Desert", forgotten_tribe: "The Forgotten Tribe", cloth_for_catan: "Cloth for Catan", wonders_of_catan: "The Wonders of Catan", new_world: "New World" })[gameState.settings.seafarersScenario] ?? "Heading for New Shores");
  return names.join(" · ") || "CORE GAME";
}
function selectedModeSummary() {
  const names = EXTENSION_GROUPS.filter((group) => selectedExtensions.has(group.id)).map((group) => group.title);
  if (selectedExtensions.has("explorers_pirates")) names.push(({ land_ho: "Land Ho!", pirate_lairs: "Pirate Lairs", fish_for_catan: "Fish for Catan", spices_for_catan: "Spices for Catan", explorers_pirates: "Combined E&P house variant" })[lobbySettings.epMission] ?? "Land Ho!");
  if (selectedExtensions.has("seafarers")) names.push(({ heading_new_shores: "Heading for New Shores", four_islands: "The Four Islands", fog_islands: "The Fog Islands", through_desert: "Through the Desert", forgotten_tribe: "The Forgotten Tribe", cloth_for_catan: "Cloth for Catan", wonders_of_catan: "The Wonders of Catan", new_world: "New World" })[lobbySettings.seafarersScenario] ?? "Heading for New Shores");
  return names.length ? names.join(" · ") : "Core game";
}
function moduleCard(group) {
  const item = getRuleModules().find((mod) => mod.id === group.id);
  const active = selectedExtensions.has(group.id);
  const referenceOnly = item.implementation === "scaffold";
  const status = referenceOnly ? "Rule reference · not playable yet" : item.id === "explorers_pirates" ? "Five generated mission modes · printed setups in progress" : item.implementation === "partial" ? "Some expansion rules playable · coverage in progress" : "Playable module";
  const stateLabel = `aria-pressed="${active}" aria-label="${active ? "Remove" : "Add"} ${escapeHtml(group.title)} ${referenceOnly ? "rule module" : "game mode"}"`;
  return `<button class="module-card ${active ? "selected" : ""}" data-extension="${group.id}" ${referenceOnly ? "disabled aria-disabled=\"true\"" : stateLabel}>
    <span class="module-tag">${group.tag}</span><span class="module-check">${active ? "✓" : "+"}</span>
    <strong>${escapeHtml(group.title)}</strong><span>${escapeHtml(item.description)}</span>
    <small class="module-status ${referenceOnly || item.implementation === "partial" ? "muted partial" : ""}">${status}</small>
  </button>`;
}

function tbScenarioSelector() {
  if (!selectedExtensions.has("traders_barbarians")) return "";
  const supported = new Set(["fishermen", "rivers", "caravans", "barbarian_attack", "merchant_trains"]);
  if (selectedExtensions.has("cities_knights") || selectedExtensions.has("seafarers")) { supported.delete("barbarian_attack"); supported.delete("merchant_trains"); }
  const status = lobbySettings.tbScenario === "fishermen"
    ? "Fishermen of Catan is playable, including supported Seafarers and Cities & Knights interactions."
    : lobbySettings.tbScenario === "rivers"
      ? "Rivers of Catan is playable on a generated river board. The printed layouts and some expansion combinations are still in progress."
      : lobbySettings.tbScenario === "caravans"
        ? "Camel-route voting and scoring are playable on a generated map. Route merging, printed layouts, and some combinations remain in progress."
      : lobbySettings.tbScenario === "barbarian_attack"
        ? selectedExtensions.has("cities_knights") || selectedExtensions.has("seafarers")
          ? "Barbarian Attack can currently run by itself, with teams, and with hidden tiles. Its Cities & Knights and Seafarers combinations are not implemented."
          : "Barbarian Attack is playable with coastal attacks, knight movement, prisoner battles, gold, and conquest on a generated scenario board."
       : lobbySettings.tbScenario === "merchant_trains"
         ? "Build a settlement or city to earn a wagon. At the end of your turn, vote on where it joins a train; wagons can extend Longest Road and buildings between wagons score extra points."
       : "That scenario is documented in the rulebook but is not playable yet.";
  return `<label class="setting module-scenario-setting"><span>Traders & Barbarians scenario</span><select data-setting="tbScenario">${TB_SCENARIOS.map(([id, name]) => `<option value="${id}" ${supported.has(id) ? "" : "disabled"} ${lobbySettings.tbScenario === id ? "selected" : ""}>${name}${supported.has(id) ? "" : " · not playable yet"}</option>`).join("")}</select><small>${status}</small></label>`;
}

function seafarersScenarioSelector() {
  if (!selectedExtensions.has("seafarers")) return "";
  const scenarios = [["heading_new_shores", "1 · Heading for New Shores"], ["four_islands", "2 · The Four Islands"], ["fog_islands", "3 · The Fog Islands"], ["through_desert", "4 · Through the Desert"], ["forgotten_tribe", "5 · The Forgotten Tribe · generated"], ["cloth_for_catan", "6 · Cloth for Catan · generated"], ["wonders_of_catan", "8 · The Wonders of Catan · generated"], ["new_world", "New World · variable setup"]];
  const notes = {
    heading_new_shores: "Sail to the remote island; its first settlement earns 2 discovery points. Generated map adaptation.",
    four_islands: "Choose one or two starting islands as home; the first settlement on each other island earns 2 points. Generated map adaptation.",
    fog_islands: "Routes reveal face-down terrain and number tiles; discovering land grants one resource. Generated map adaptation.",
    through_desert: "Start on the main island; the desert separates unexplored regions, each worth a first-settlement bonus. Generated map adaptation.",
    forgotten_tribe: "Explore marked sea routes for eight VP tokens, four face-down development cards, and six port tokens. Generated reward layout.",
    cloth_for_catan: "Place three settlements in setup, connect routes to eight cloth-producing village hexes, and win at 14 points. Generated village layout.",
    wonders_of_catan: "Build one of five wonders through four levels, with 1 VP for your first settlement on each small island. Generated board and marker locations.",
    new_world: "Choose one or two starting islands as home; your first settlement on each other island earns 1 point. Generated variable-map adaptation.",
  };
  return `<label class="setting module-scenario-setting"><span>Seafarers scenario</span><select data-setting="seafarersScenario">${scenarios.map(([id, name]) => `<option value="${id}" ${lobbySettings.seafarersScenario === id ? "selected" : ""}>${name} · playable</option>`).join("")}</select><small>${notes[lobbySettings.seafarersScenario]} Scenario 7, Pirate Islands, is still in progress.</small></label>`;
}

function epMissionSelector() {
  if (!selectedExtensions.has("explorers_pirates")) return "";
  const missions = [["land_ho", "Land Ho! · playable adaptation"], ["pirate_lairs", "Pirate Lairs · playable adaptation"], ["fish_for_catan", "Fish for Catan · playable adaptation"], ["spices_for_catan", "Spices for Catan · playable adaptation"], ["explorers_pirates", "Explorers & Pirates · combined mission · playable adaptation"]];
  const mission = lobbySettings.epMission;
  const note = mission === "land_ho" ? "Explore generated islands, move ships, and found settlements from settler ships." : mission === "pirate_lairs" ? "Add three crew lairs, gold fields, pirate battles, and mission scoring." : mission === "fish_for_catan" ? "Add fish shoals, one fish roll per turn, cargo, and delivery at the Council." : mission === "spices_for_catan" ? "Add spice villages, crew abilities, sacks, and delivery at the Council." : "Combine lairs, fish shoals, spice villages, crew abilities, pirate battles, and Council deliveries.";
  return `<label class="setting module-scenario-setting"><span>Explorers & Pirates mission</span><select data-setting="epMission">${missions.map(([id, name]) => `<option value="${id}" ${mission === id ? "selected" : ""}>${name}</option>`).join("")}</select><small>${note} All five use generated board layouts rather than the printed scenario maps.</small></label>`;
}

function boardGeometry(board, { preview = false, isEditor = false } = {}) {
  const tileFill = { forest: "#56856f", hills: "#c87b60", pasture: "#89a879", fields: "#d5bb68", mountains: "#85929b", desert: "#d9b787", sea: "#244f5f", gold_fields: "#e0c76f", lake: "#6daeb4", swamp: "#698c86", oasis: "#c7aa76", castle: "#667278", quarry: "#b3a89b", glassworks: "#7ca49d", trade_castle: "#9a7c68", watering_hole: "#6daeb4" };
  const barbarianAttack = !preview && !isEditor && gameState?.expansions.traders_barbarians?.scenario === "barbarian_attack";
  const merchantTrains = !preview && !isEditor && gameState?.expansions.traders_barbarians?.scenario === "merchant_trains";
  const castleGroupColors = ["#9278cc", "#6b9b73", "#a87855"];
  const castleEdgeGroups = new Map((board.castleEdgeGroups ?? []).flatMap((edges, group) => edges.map((edgeId) => [edgeId, group])));
  const corners = (tile) => Array.from({ length: 6 }, (_, i) => `${(tile.x + 34 * Math.cos(Math.PI / 3 * i)).toFixed(2)},${(tile.y + 34 * Math.sin(Math.PI / 3 * i)).toFixed(2)}`).join(" ");
  const explorersPirates = !preview && !isEditor && gameState?.extensions.includes("explorers_pirates");
  const selectedVertexIds = !preview && gameState && !isEditor ? new Set(gameState.phase === "setup_settlement" && gameState.currentPlayer === localPlayerId ? legalVertices(gameState, localPlayerId, true) : explorersPirates && gameState.phase === "movement" && myTurn() && buildMode === "found_settlement" ? legalExplorerSettleVertices(gameState, localPlayerId) : ["main", "paired_action", "between_build"].includes(gameState.phase) && myTurn() && buildMode === "settlement" ? legalVertices(gameState, localPlayerId) : ["main", "paired_action", "between_build"].includes(gameState.phase) && myTurn() && buildMode === "knight" ? legalKnightVertices(gameState, localPlayerId) : ["main", "paired_action"].includes(gameState.phase) && myTurn() && buildMode === "move_knight" && selectedKnightSource !== null ? legalKnightMoves(gameState, localPlayerId, selectedKnightSource).map((move) => move.toVertex) : gameState.phase === "knight_displace" && gameState.currentPlayer === localPlayerId && gameState.pendingKnightDisplacement ? legalKnightRelocations(gameState, localPlayerId, gameState.pendingKnightDisplacement.fromVertex) : []) : new Set();
  const setupShipVertex = explorersPirates ? gameState?.setupVerticesByPlayer?.[localPlayerId]?.settlementVertex : gameState?.lastSetupVertex;
  const setupShipEdges = setupShipVertex === null || setupShipVertex === undefined ? [] : legalShips(gameState, localPlayerId).filter((edgeId) => { const edge = gameState.board.edges[edgeId]; return edge.a === setupShipVertex || edge.b === setupShipVertex; });
  const selectedEdgeIds = !preview && gameState && !isEditor && gameState.phase === "barbarian_movement" && myTurn() && buildMode?.startsWith("barbarian_move") && selectedBarbarianKnightEdge !== null ? new Set(legalBarbarianKnightMoves(gameState, localPlayerId, selectedBarbarianKnightEdge, buildMode.endsWith("5") ? 5 : 3).map((move) => move.toEdge)) : !preview && gameState && !isEditor && gameState.phase === "setup_road" && gameState.currentPlayer === localPlayerId ? new Set(buildMode === "setup_ship" && gameState.extensions.includes("seafarers") ? setupShipEdges : legalRoads(gameState, localPlayerId, explorersPirates ? gameState.setupVerticesByPlayer?.[localPlayerId]?.settlementVertex : gameState.lastSetupVertex)) : !preview && gameState && !isEditor && ["main", "paired_action", "between_build"].includes(gameState.phase) && myTurn() && buildMode === "road" ? new Set(legalRoads(gameState, localPlayerId)) : !preview && gameState && !isEditor && ["main", "paired_action", "between_build"].includes(gameState.phase) && myTurn() && buildMode === "bridge" ? new Set(legalBridges(gameState, localPlayerId)) : !preview && gameState && !isEditor && ["main", "paired_action", "between_build"].includes(gameState.phase) && myTurn() && buildMode === "ship" ? new Set(legalShips(gameState, localPlayerId, explorersPirates && myPlayer()?.pieces.ships >= 3 ? selectedShipEdge : null)) : !preview && gameState && !isEditor && explorersPirates && gameState.phase === "main" && myTurn() && buildMode === "load_settler" ? new Set((myPlayer()?.ships ?? []).filter((ship) => !ship.cargo?.settler && [board.edges[ship.edge].a, board.edges[ship.edge].b].some((vertexId) => myPlayer().structures.some((building) => building.kind === "harbor" && building.vertex === vertexId))).map((ship) => ship.edge)) : !preview && gameState && !isEditor && ["main", "paired_action", "movement"].includes(gameState.phase) && myTurn() && buildMode === "move_ship" && selectedShipEdge !== null ? new Set(legalShipMoves(gameState, localPlayerId).filter((move) => move.fromEdge === selectedShipEdge).map((move) => move.toEdge)) : new Set();
  if (!preview && gameState && !isEditor && gameState.phase === "setup_ship" && gameState.currentPlayer === localPlayerId) legalExplorerStarterShipEdges(gameState, localPlayerId).forEach((edgeId) => selectedEdgeIds.add(edgeId));
  const robberTargets = !preview && gameState && !isEditor && gameState.phase === "move_robber" && gameState.robberOwner === localPlayerId ? new Set(gameState.robberMovement === "knight_pirate" || (robberChoice === "pirate" && gameState.robberMovement === "roll" && gameState.extensions.includes("seafarers")) ? legalPirateTiles(gameState) : gameState.robberMovement === "knight_chase" ? legalRobberChaseTiles(gameState) : legalRobberTiles(gameState)) : new Set();
  const epPirateTargets = !preview && gameState && !isEditor && ["ep_pirate_move", "ep_pirate_place"].includes(gameState.phase) && myTurn() ? new Set(legalExplorerPirateTiles(gameState)) : new Set();
  if (merchantTrains && gameState.phase === "wagon_vote" && myTurn()) legalWagonPlacements(gameState).forEach((edgeId) => selectedEdgeIds.add(edgeId));
  const fogEnabled = !preview && !isEditor && fogViewEnabled && gameState?.extensions?.includes("fog");
  const revealed = new Set();
  if (fogEnabled) {
    for (const structure of myPlayer()?.structures ?? []) for (const tileId of board.vertices[structure.vertex]?.tiles ?? []) revealed.add(tileId);
    for (const tile of board.tiles) if (tile.terrain === "desert" || tile.terrain === "watering_hole") revealed.add(tile.id);
  }
  const explorersRevealed = new Set(gameState?.expansions?.explorers_pirates?.revealedTiles ?? []);
  if (lastFogViewer !== localPlayerId) { revealedBefore = new Set(); lastFogViewer = localPlayerId; }
  const hexes = board.tiles.map((tile) => {
    const hidden = Boolean(tile.fogHidden) || (fogEnabled && !revealed.has(tile.id)) || (explorersPirates && tile.islandId && !tile.homeIsland && !explorersRevealed.has(tile.id));
    const fresh = !hidden && ((tile.fogRevealed && !revealedBefore.has(tile.id)) || (fogEnabled && revealed.has(tile.id) && !revealedBefore.has(tile.id)) || (explorersPirates && tile.islandId && !tile.homeIsland && !revealedBefore.has(tile.id)));
    const number = tile.conquered ? `<circle class="number-token conquered-token" cx="${tile.x}" cy="${tile.y}" r="11"/><path d="M${tile.x-5} ${tile.y-4}l10 8m0-8-10 8" stroke="#58636a" stroke-width="1.5"/>` : tile.number ? `<circle class="number-token ${[6, 8].includes(tile.number) ? "hot" : ""}" cx="${tile.x}" cy="${tile.y}" r="11"/><text class="number-text ${[6, 8].includes(tile.number) ? "hot-text" : ""}" x="${tile.x}" y="${tile.y + 4}">${tile.number}</text><text class="pip-text" x="${tile.x}" y="${tile.y + 15}">${"●".repeat(6 - Math.abs(7 - tile.number))}</text>` : tile.terrain === "castle" ? `<g class="castle-label"><path d="M${tile.x-10} ${tile.y+7}v-12h4v4h4v-4h4v12z"/><text x="${tile.x}" y="${tile.y+15}">CASTLE</text></g>` : tile.terrain === "lake" ? `<g class="lake-label"><path d="M${tile.x-8} ${tile.y-2}q7-7 16 0q-9 7-16 0m0 0-5-4v8z"/><circle cx="${tile.x+4}" cy="${tile.y-2}" r=".7"/><text x="${tile.x}" y="${tile.y + 12}">2 · 3 · 11 · 12</text></g>` : tile.terrain === "swamp" ? `<g class="swamp-label"><path d="M${tile.x-10} ${tile.y-4}q5-4 10 0t10 0M${tile.x-10} ${tile.y}q5-4 10 0t10 0"/><text x="${tile.x}" y="${tile.y + 12}">SWAMP</text></g>` : tile.terrain === "oasis" ? `<g class="oasis-label"><path d="M${tile.x-9} ${tile.y+4}q5-8 9 0q4-8 9 0M${tile.x-8} ${tile.y+7}q8 3 16 0"/><text x="${tile.x}" y="${tile.y+17}">OASIS</text></g>` : "";
    const extraNumber = tile.extraNumbers?.length && tile.number ? `<circle class="extra-number-token" cx="${tile.x + 8}" cy="${tile.y + 8}" r="4.2"/><text class="extra-number-text" x="${tile.x + 8}" y="${tile.y + 9.5}">${tile.extraNumbers[0]}</text>` : "";
    const lair = gameState?.expansions?.explorers_pirates?.pirateLairs?.[tile.id];
    const lairMarker = !hidden && tile.feature === "lair" && lair && !lair.captured ? `<g class="ep-lair-marker" aria-label="Pirate lair, ${lair.crews.length} of 3 crews"><circle cx="${tile.x}" cy="${tile.y}" r="12"/><text x="${tile.x}" y="${tile.y+3}">L ${lair.crews.length}/3</text></g>` : "";
    const lairCrews = (!hidden && lair?.crews?.map((crew, index) => { const participant = gameState.players.find((entry) => entry.id === crew.playerId); return `<circle class="ep-crew-marker" cx="${tile.x+(index-1)*10}" cy="${tile.y+21}" r="5" fill="${participant?.color ?? "#fff"}" aria-label="${escapeHtml(participant?.name ?? "Player")} crew"/>`; }).join("")) ?? "";
    const epFeatureMarker = !hidden && tile.feature === "fish_shoal" ? `<g class="ep-feature-marker fish-shoal-marker" aria-label="Fish shoal${tile.fishHaul ? ", fish haul available" : ""}"><circle cx="${tile.x}" cy="${tile.y}" r="11"/><text x="${tile.x}" y="${tile.y+3}">${tile.fishHaul ? "FISH" : "≈"}</text>${tile.fishHaul ? `<circle class="ep-cargo-dot" cx="${tile.x+9}" cy="${tile.y-8}" r="3.5"/>` : ""}</g>` : !hidden && tile.feature === "spice_farm" ? `<g class="ep-feature-marker spice-farm-marker" aria-label="Spice village on ${tile.number}, ${tile.spiceSacks ?? 0} sacks remain"><text x="${tile.x}" y="${tile.y+22}">SPICE · ${tile.number}</text><text class="ep-feature-count" x="${tile.x}" y="${tile.y+28}">${tile.spiceSacks ?? 0} sacks</text></g>` : !hidden && tile.feature === "council" ? `<g class="ep-feature-marker council-marker" aria-label="Council of Catan"><circle cx="${tile.x}" cy="${tile.y}" r="12"/><text x="${tile.x}" y="${tile.y+3}">COUNCIL</text></g>` : "";
    const dockMarkers = !hidden && tile.feature === "council" ? (tile.councilDockIndexes ?? [0, 3]).map((index) => { const vertex = board.vertices[tile.vertices[index]]; return vertex ? `<g class="council-dock-marker" aria-label="Council dock"><circle cx="${vertex.x}" cy="${vertex.y}" r="4.2"/><text x="${vertex.x}" y="${vertex.y+1.6}">⚓</text></g>` : ""; }).join("") : "";
    const clothVillageMarker = !hidden && gameState?.extensions?.includes("seafarers") && tile.feature === "cloth_village" ? `<g class="cloth-village-marker" aria-label="Village, ${gameState.expansions.seafarers.villages[tile.id]?.cloth ?? 0} cloth remain"><circle cx="${tile.x}" cy="${tile.y+23}" r="7" fill="#8b5f76" stroke="#fff6e9" stroke-width="1"/><text x="${tile.x}" y="${tile.y+25}" text-anchor="middle" font-size="4.8" font-weight="800" fill="#fff8ed">C ${gameState.expansions.seafarers.villages[tile.id]?.cloth ?? 0}</text></g>` : "";
    const terrain = hidden ? "?" : (isEditor ? (TERRAIN_LABELS[tile.terrain]?.slice(0, 2).toUpperCase() ?? "??") : "");
    const tileFillColor = hidden ? "#7d929b" : (tileFill[tile.terrain] ?? "#9a826d");
    const onClick = preview ? "" : `data-tile="${tile.id}"`;
    return `<g class="hex-group ${hidden ? "fogged" : ""} ${fresh ? "fresh-reveal" : ""} ${isEditor && tile.id === editorSelection ? "editor-selected" : ""}" ${onClick}>
      <polygon class="hex-tile ${isEditor ? "editor-tile" : ""}" points="${corners(tile)}" fill="${tileFillColor}"/>
      ${hidden ? `<text class="fog-question" x="${tile.x}" y="${tile.y + 7}">?</text>` : `${terrain ? `<text class="editor-terrain" x="${tile.x}" y="${tile.y + 4}">${terrain}</text>` : number + extraNumber}`}${clothVillageMarker}
      ${!hidden && tile.terrain === "watering_hole" ? `<g class="watering-hole-label" aria-label="Watering hole"><text x="${tile.x}" y="${tile.y+1}">WATERING</text><text x="${tile.x}" y="${tile.y+7}">HOLE</text></g>` : ""}
      ${!hidden && tile.id === board.robber ? `<g class="robber" transform="translate(${tile.x},${tile.y - 17})"><circle r="7"/><path d="M-6 11q6-7 12 0v4h-12z"/></g>` : ""}
      ${!hidden && tile.id === board.pirate ? `<g class="pirate-marker" transform="translate(${tile.x},${tile.y})" aria-label="Pirate"><path d="M-10 2h20l-4 6H-6z"/><path d="M-1-9v10h7z"/><path d="M-5-6v7h3v-7z"/></g>` : ""}
      ${!hidden && tile.barbarianCount ? `<g class="barbarian-stack" aria-label="${tile.barbarianCount} barbarian${tile.barbarianCount === 1 ? "" : "s"}" transform="translate(${tile.x},${tile.y+22})">${Array.from({length:tile.barbarianCount},(_,i)=>`<circle cx="${(i-(tile.barbarianCount-1)/2)*9}" cy="0" r="4"/><text x="${(i-(tile.barbarianCount-1)/2)*9}" y="1.6">B</text>`).join("")}</g>` : ""}
      ${lairMarker}${lairCrews}${epFeatureMarker}${dockMarkers}
      ${(robberTargets.has(tile.id) || epPirateTargets.has(tile.id)) && !hidden ? `<circle class="tile-target" cx="${tile.x}" cy="${tile.y}" r="27"/>` : ""}
      ${hidden ? "" : ""}</g>`;
  }).join("");
  if (fogEnabled) revealedBefore = new Set([...revealedBefore, ...revealed]);
  if (explorersPirates) revealedBefore = new Set([...revealedBefore, ...explorersRevealed]);
  if (gameState?.settings?.seafarersScenario === "fog_islands") for (const tile of board.tiles) if (!tile.fogHidden) revealedBefore.add(tile.id);
  const roadLines = board.edges.map((edge) => {
    const a = board.vertices[edge.a]; const b = board.vertices[edge.b];
    const owner = !preview && !isEditor ? gameState?.players?.find((player) => player.roads.includes(edge.id) || player.bridges?.includes(edge.id)) : null;
    const bridge = Boolean(owner?.bridges?.includes(edge.id));
    const chosen = selectedEdgeIds.has(edge.id);
    const castleColor = barbarianAttack && castleEdgeGroups.has(edge.id) ? castleGroupColors[castleEdgeGroups.get(edge.id)] : null;
    return `<line class="board-edge ${chosen ? "edge-selectable" : ""} ${owner ? bridge ? "built-bridge" : "built-road" : ""}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${owner?.color ?? castleColor ?? "#fbf5e9"}" stroke-width="${owner ? bridge ? 6 : 5 : chosen ? 4 : castleColor ? 2.4 : 1.1}" ${bridge ? `stroke-dasharray="4 2"` : ""} ${owner && !chosen ? "" : `data-edge="${edge.id}"`}/>`;
  }).join("");
  const merchantMarks = merchantTrains ? (gameState.expansions.traders_barbarians.merchantTrains.wagons ?? []).map((wagon) => { const edge = board.edges[wagon.edgeId]; if (!edge) return ""; const a = board.vertices[edge.a]; const b = board.vertices[edge.b]; const player = gameState.players.find((entry) => entry.id === wagon.playerId); const angle = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI; return `<g class="wagon-marker" transform="translate(${(a.x+b.x)/2},${(a.y+b.y)/2}) rotate(${angle})" aria-label="${escapeHtml(player?.name ?? "Player")}'s wagon"><rect x="-8" y="-4" width="16" height="8" rx="2" fill="${player?.color ?? "#546c5d"}"/><circle cx="-5" cy="5" r="1.8"/><circle cx="5" cy="5" r="1.8"/><path d="M-4-4v-3h8v3" fill="none" stroke="${player?.color ?? "#546c5d"}" stroke-width="1.4"/></g>`; }).join("") : "";
  const riverLines = !preview && !isEditor && board.riverPath?.length > 1 ? `<polyline class="river-path" points="${board.riverPath.map((point) => `${point.x},${point.y}`).join(" ")}" fill="none" stroke="#4f9eaa" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" opacity=".82"/>` : "";
  const caravanMarkers = gameState && !preview && !isEditor && gameState.expansions.traders_barbarians?.scenario === "caravans" ? gameState.expansions.traders_barbarians.caravanRoutes.flatMap((route) => route.edges.map((edgeId) => { const edge = board.edges[edgeId]; if (!edge) return ""; const a = board.vertices[edge.a]; const b = board.vertices[edge.b]; const angle = Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI; return `<g class="camel-marker" transform="translate(${(a.x+b.x)/2},${(a.y+b.y)/2}) rotate(${angle})"><path d="M-8 2q2-4 4-1q1-4 4-1q1-3 3 0l3 2-1 3h-13z"/><circle cx="5.5" cy="5" r="1"/></g>`; })).join("") : "";
  const bridgeSiteMarkers = !preview && !isEditor && board.bridgeSites?.length ? board.bridgeSites.map((edgeId) => { const edge = board.edges[edgeId]; if (!edge) return ""; const a = board.vertices[edge.a]; const b = board.vertices[edge.b]; return `<circle class="bridge-site-marker" cx="${(a.x + b.x) / 2}" cy="${(a.y + b.y) / 2}" r="3.1" aria-label="Bridge site"/>`; }).join("") : "";
  const shipMarkers = gameState && !preview && !isEditor ? gameState.players.flatMap((player) => (player.ships ?? []).map((ship) => {
    const edge = board.edges[ship.edge]; if (!edge) return "";
    const a = board.vertices[edge.a]; const b = board.vertices[edge.b];
    const byHarbor = [edge.a, edge.b].some((vertexId) => player.structures.some((building) => building.kind === "harbor" && building.vertex === vertexId));
    const canLoadCrew = buildMode === "load_crew" && gameState.phase === "main" && byHarbor && !ship.cargo?.settler && (ship.cargo?.crews ?? 0) < 2;
    const canUnloadCrew = buildMode === "unload_crew" && gameState.phase === "movement" && (ship.cargo?.crews ?? 0) > 0;
    const selectable = player.id === localPlayerId && ((buildMode === "move_ship" && legalShipMoves(gameState, localPlayerId).some((move) => move.fromEdge === ship.edge)) || (buildMode === "load_settler" && byHarbor && !ship.cargo?.settler) || canLoadCrew || canUnloadCrew || (["load_fish", "load_spice"].includes(buildMode) && gameState.phase === "movement") || (buildMode === "deliver_cargo" && legalExplorerCouncilDockEdges(gameState).includes(ship.edge) && (ship.cargo?.fish || ship.cargo?.spices) && gameState.phase === "movement") || (buildMode === "chase_ep_pirate" && legalExplorerPirateBattleShips(gameState, localPlayerId).some((entry) => entry.edge === ship.edge)) || (buildMode === "ship" && explorersPirates && player.pieces.ships >= 3));
    const target = selectedEdgeIds.has(ship.edge);
    return `<g class="ship-piece ${selectable ? "ship-movable" : ""} ${target ? "ship-target" : ""}" transform="translate(${(a.x + b.x) / 2},${(a.y + b.y) / 2}) rotate(${Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI})" ${selectable ? `data-ship-edge="${ship.edge}"` : ""} aria-label="${player.name}'s ship${ship.cargo?.settler ? " carrying a settler" : ""}${ship.cargo?.crews ? ` carrying ${ship.cargo.crews} crew` : ""}${ship.cargo?.fish ? " carrying fish" : ""}${ship.cargo?.spices ? ` carrying ${ship.cargo.spices} spice sacks` : ""}"><path d="M-9 1h18l-4 5h-10z" fill="${player.color}"/><path d="M-1-7v8h6z" fill="#fff8e9"/><path d="M-4-4v5h2v-5z" fill="#fff8e9"/>${ship.cargo?.settler ? `<circle cx="6" cy="-5" r="3" fill="#fff8e9" stroke="${player.color}" stroke-width="1.4"/><text x="6" y="-4" fill="${player.color}" font-size="3.5" text-anchor="middle">S</text>` : ""}${ship.cargo?.crews ? `<text class="ship-crew-count" x="7" y="-4">${ship.cargo.crews}C</text>` : ""}${ship.cargo?.fish ? `<text class="ship-crew-count" x="7" y="5">F</text>` : ""}${ship.cargo?.spices ? `<text class="ship-crew-count" x="-7" y="-5">${ship.cargo.spices}S</text>` : ""}</g>`;
  })).join("") : "";
  const forgottenRewardMarkers = gameState && !preview && !isEditor && gameState.extensions.includes("seafarers") && gameState.settings.seafarersScenario === "forgotten_tribe" ? Object.entries(gameState.expansions.seafarers?.edgeRewards ?? {}).map(([edgeKey, reward]) => {
    const edge = board.edges[Number(edgeKey)]; if (!edge) return "";
    const a = board.vertices[edge.a]; const b = board.vertices[edge.b]; const x = (a.x + b.x) / 2; const y = (a.y + b.y) / 2 - 9;
    const label = reward.kind === "vp" ? "1" : reward.kind === "development" ? "?" : reward.resource ? ({ wood: "W", brick: "B", sheep: "S", wheat: "G", ore: "O" }[reward.resource]) : "3";
    const tint = reward.kind === "vp" ? "#d3a84d" : reward.kind === "development" ? "#6b5462" : "#4d8490";
    return '<g class="forgotten-reward-marker" transform="translate(' + x + ',' + y + ')" aria-label="' + (reward.kind === "vp" ? "One victory point" : reward.kind === "development" ? "Face-down development card" : "Port") + '"><circle r="5.5" fill="' + tint + '" stroke="#fff7e7" stroke-width="1.2"/><text y="1.8" text-anchor="middle" font-size="5.5" font-weight="800" fill="#fffaf0">' + label + '</text></g>';
  }).join("") : "";
  const barbarianKnightMarkers = gameState && !preview && !isEditor && gameState.expansions.traders_barbarians?.scenario === "barbarian_attack" ? gameState.players.flatMap((player) => (player.barbarianKnights ?? []).map((knight) => {
    const edge = board.edges[knight.edge]; if (!edge) return "";
    const a = board.vertices[edge.a]; const b = board.vertices[edge.b]; const selectable = player.id === localPlayerId && gameState.phase === "barbarian_movement" && buildMode?.startsWith("barbarian_move") && legalBarbarianKnightMoves(gameState, localPlayerId, knight.edge, buildMode.endsWith("5") ? 5 : 3).length > 0;
    return `<g class="barbarian-knight ${selectable ? "knight-selectable" : ""}" transform="translate(${(a.x+b.x)/2},${(a.y+b.y)/2})" ${selectable ? `data-barbarian-knight-edge="${knight.edge}"` : ""} aria-label="${player.name}'s knight"><circle r="7" fill="${player.color}"/><text y="2.4">K</text></g>`;
  })).join("") : "";
  const knightMarkers = gameState && !preview && !isEditor && gameState.extensions.includes("cities_knights") ? gameState.players.flatMap((player) => (player.knights ?? []).map((knight) => { const vertex = board.vertices[knight.vertex]; const selectable = player.id === localPlayerId && ((buildMode === "move_knight" && legalKnightMoves(gameState, localPlayerId).some((move) => move.fromVertex === knight.vertex)) || (buildMode === "chase_robber" && legalKnightRobberVertices(gameState, localPlayerId).includes(knight.vertex)) || (buildMode === "chase_pirate" && legalKnightPirateVertices(gameState, localPlayerId).includes(knight.vertex))); return `<g class="knight-marker ${knight.active ? "active" : "inactive"} ${player.id === localPlayerId ? "own-knight" : ""} ${selectable ? "knight-selectable" : ""}" transform="translate(${vertex.x},${vertex.y})" ${selectable ? `data-vertex="${knight.vertex}"` : ""} aria-label="${player.name}'s ${knight.active ? "active" : "inactive"} knight"><circle r="7" fill="${player.color}"/><text y="2.4">K</text></g>`; })).join("") : "";
  const buildings = gameState && !preview && !isEditor ? gameState.players.flatMap((player) => player.structures.map((building) => {
    const vertex = board.vertices[building.vertex]; const x = vertex.x; const y = vertex.y;
    if (building.kind === "city") return `<g class="piece city-piece" transform="translate(${x},${y})"><path d="M-7 3v-8h4v3h4v-3h4v8l3 4h-18z" fill="${player.color}"/><path d="M-8 8h16" stroke="#fff9ed" stroke-width="1.6"/></g>`;
    const isHarbor = building.kind === "harbor";
    const cargo = building.cargo ?? { fish: 0, spices: 0 };
    const cargoLabel = cargo.settler ? "S" : cargo.fish ? "F" : cargo.crews && cargo.spices ? "2" : cargo.crews ? `${cargo.crews}C` : cargo.spices ? `${cargo.spices}P` : "";
    const cargoDescription = [cargo.settler ? "settler" : "", cargo.fish ? "fish haul" : "", cargo.crews ? `${cargo.crews} crew` : "", cargo.spices ? `${cargo.spices} spice sacks` : ""].filter(Boolean).join(", ");
    const harborBadge = isHarbor ? `<circle cx="7" cy="-6" r="4.4" fill="#fff8e9" stroke="${player.color}" stroke-width="1.5"/><text x="7" y="-4.5" fill="${player.color}" font-size="4.5" font-weight="700" text-anchor="middle">${cargoLabel || "H"}</text>` : "";
    return `<g class="piece settlement-piece ${isHarbor ? "harbor-settlement-piece" : ""}" transform="translate(${x},${y})" aria-label="${player.name}'s ${isHarbor ? `harbor settlement${cargoDescription ? ` storing ${cargoDescription}` : ""}` : "settlement"}"><path d="M-8 0 0-7 8 0v8h-16z" fill="${player.color}"/><path d="M-4 4h3v4h-3z" fill="#fff9ed"/>${harborBadge}</g>`;
  })).join("") : "";
  const markers = board.vertices.map((vertex) => {
    const wonderMarks = !preview && !isEditor && gameState?.settings?.seafarersScenario === "wonders_of_catan"
      ? (vertex.wonderMarkers ?? []).map((marker) => {
        const labels = { great_wall: ["GW", "#9a754a"], great_bridge: ["GB", "#9278cc"], x: ["×", "#b45f4d"] };
        const [label, color] = labels[marker] ?? ["", "#62737b"];
        return `<g class="wonder-board-marker" transform="translate(${vertex.x},${vertex.y})" aria-label="${marker.replaceAll("_", " ")} marker"><circle r="8" fill="${color}" stroke="#fff7e8" stroke-width="1.5"/><text x="0" y="2.5" text-anchor="middle" font-size="5.5" font-weight="800" fill="#fff">${label}</text></g>`;
      }).join("")
      : "";
    if (gameState?.players?.some((player) => player.structures.some((building) => building.vertex === vertex.id))) return wonderMarks;
    const selectable = selectedVertexIds.has(vertex.id);
    const citySpot = !preview && !isEditor && ["main", "paired_action", "between_build"].includes(gameState?.phase) && myTurn() && buildMode === "city" && gameState?.players?.some((player) => player.id === localPlayerId && player.structures.some((building) => building.vertex === vertex.id && building.kind === "settlement"));
    const harborSpot = explorersPirates && gameState?.phase === "main" && myTurn() && buildMode === "harbor" && myPlayer()?.structures.some((building) => building.vertex === vertex.id && building.kind === "settlement") && vertex.edges.some((edgeId) => isEPCoastalRoute(board, edgeId));
    const knightSpot = !preview && !isEditor && ["main", "paired_action"].includes(gameState?.phase) && myTurn() && buildMode === "activate_knight" && gameState?.players?.find((player) => player.id === localPlayerId)?.knights?.some((knight) => knight.vertex === vertex.id && !knight.active);
    const target = selectable || citySpot || harborSpot ? `<circle class="vertex-target ${citySpot || harborSpot ? "city-target" : ""}" cx="${vertex.x}" cy="${vertex.y}" r="5" data-vertex="${vertex.id}"/>` : knightSpot ? `<circle class="vertex-target knight-target" cx="${vertex.x}" cy="${vertex.y}" r="8" data-vertex="${vertex.id}"/>` : "";
    return target + wonderMarks;
  }).join("");
  const portLabels = (board.ports ?? []).map((port) => {
    const edge = board.edges[port.edge]; if (!edge) return "";
    const a = board.vertices[edge.a]; const b = board.vertices[edge.b]; const x = (a.x + b.x) / 2; const y = (a.y + b.y) / 2;
    const label = `${port.ratio}:1`;
    const tint = port.resource ? ({ wood: "#56856f", brick: "#c87b60", sheep: "#89a879", wheat: "#c6a548", ore: "#718494" }[port.resource]) : "#587984";
    const art = {
      wood: `<path d="M0-4 4 1H2l2 3h-8l2-3h-2z"/><path d="M-.8 3h1.6v2h-1.6z"/>`,
      brick: `<path d="M-4-3h3v2h-3zM1-3h3v2H1zM-2 0h3v2h-3zM2 0h2v2H2zM-4 3h3v2h-3zM1 3h3v2H1z"/>`,
      sheep: `<path d="M-3 1a2 2 0 0 1-1-3 2 2 0 0 1 3-1 2.5 2.5 0 0 1 4 1 2 2 0 0 1 1 3 2 2 0 0 1-2 2h-4a2 2 0 0 1-1-2z"/><path d="M-2 3v2M2 3v2" stroke="currentColor" stroke-width=".8"/>`,
      wheat: `<path d="M0 5V-4M0-2l-2-2M0 0l2-2M0 2l-2-2M0 4l2-2" fill="none" stroke="currentColor" stroke-width="1"/>`,
      ore: `<path d="M0-5 4-2 3 3 0 5-4 2-3-3zM0-5v10M-3-3l6 6M4-2l-8 4" fill="none" stroke="currentColor" stroke-width=".8"/>`,
    }[port.resource] ?? `<path d="M0-5v7M-4-2a4 4 0 1 0 8 0M-2 2h4" fill="none" stroke="currentColor" stroke-width="1"/>`;
    return `<g class="port-label" transform="translate(${x},${y})" role="img" aria-label="${port.resource ? `${RESOURCE_LABELS[port.resource]} port` : "General port"}, ${label}"><rect x="-18" y="-7" width="36" height="14" rx="7"/><circle class="port-art-disc" cx="-11" cy="0" r="5" fill="${tint}"/><g class="port-picture" transform="translate(-11,0)" style="color:#fffaf0" fill="currentColor">${art}</g><text x="4" y="2">${label}</text></g>`;
  }).join("");
  const fishLabels = !preview && !isEditor && gameState?.extensions.includes("traders_barbarians") && gameState?.expansions.traders_barbarians?.scenario === "fishermen" ? (board.fishingGrounds ?? []).map((ground) => {
    const vertices = ground.vertices.map((id) => board.vertices[id]).filter(Boolean); if (!vertices.length) return "";
    const x = vertices.reduce((sum, vertex) => sum + vertex.x, 0) / vertices.length; const y = vertices.reduce((sum, vertex) => sum + vertex.y, 0) / vertices.length;
    return `<g class="fishing-ground" transform="translate(${x},${y})" aria-label="Fishing ground, number ${ground.number}"><rect x="-17" y="-9" width="34" height="18" rx="8"/><path d="M-12 0q5-5 11 0q-6 5-11 0m0 0-4-3v6z"/><circle cx="-3" cy="-.5" r=".7"/><text x="6" y="3">${ground.number}</text></g>`;
  }).join("") : "";
  const bounds = { x: Math.min(...board.vertices.map((vertex) => vertex.x)) - 13, y: Math.min(...board.vertices.map((vertex) => vertex.y)) - 13 };
  bounds.width = Math.max(...board.vertices.map((vertex) => vertex.x)) - bounds.x + 13;
  bounds.height = Math.max(...board.vertices.map((vertex) => vertex.y)) - bounds.y + 13;
  return `<svg class="board-svg ${isEditor ? "editor-svg" : ""}" viewBox="${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}" role="img" aria-label="Hex island board" preserveAspectRatio="xMidYMid meet">
    <defs><pattern id="water" width="12" height="12" patternUnits="userSpaceOnUse"><path d="M0 7q3-3 6 0t6 0" fill="none" stroke="#75aaa9" stroke-opacity=".17" stroke-width=".8"/></pattern></defs>
    <rect x="${bounds.x}" y="${bounds.y}" width="${bounds.width}" height="${bounds.height}" fill="#163a46" rx="16"/><rect x="${bounds.x}" y="${bounds.y}" width="${bounds.width}" height="${bounds.height}" fill="url(#water)" rx="16"/>
    ${hexes}${riverLines}${bridgeSiteMarkers}${roadLines}${merchantMarks}${caravanMarkers}${shipMarkers}${forgottenRewardMarkers}${barbarianKnightMarkers}${fishLabels}${portLabels}${buildings}${knightMarkers}${markers}
  </svg>`;
}

function renderHome() {
  setStatus("A little island, a lot of possibility");
  const modules = EXTENSION_GROUPS.map(moduleCard).join("");
  const savedTables = savedTableList();
  const savedTableCards = savedTables.map((entry) => `<article class="saved-table-card"><div><strong>${escapeHtml(entry.label ?? "Saved table")}</strong><small>Saved ${new Date(entry.savedAt ?? Date.now()).toLocaleString()}</small></div><button class="button secondary" data-action="resume-save" data-save-id="${escapeHtml(entry.id)}">Resume</button><button class="saved-table-remove" data-action="forget-save" data-save-id="${escapeHtml(entry.id)}" aria-label="Remove saved table">×</button></article>`).join("");
  app.innerHTML = `<section class="landing">
    <div class="landing-copy">
      <div class="eyebrow"><span class="eyebrow-line"></span> YOUR TABLE IS READY</div>
      <h1>Trade well.<br/><em>Build boldly.</em></h1>
      <p class="lead">A shared island for your favorite people. Start a private room, invite your crew, and see what the dice have in mind.</p>
      <div class="home-cta"><button class="button primary big" data-action="practice">Play a practice game <span>↗</span></button><button class="button quiet big" data-action="new-room">Host a room</button></div>
      <form class="join-strip" id="join-form"><label for="room-code">GOT A ROOM CODE?</label><div><input id="room-code" name="room" placeholder="ISLE-ABCDE" value="${escapeHtml(new URLSearchParams(location.search).get("room") ?? "")}"/><button class="button dark" type="submit">Join table <span>→</span></button></div><label class="spectator-check"><input name="spectator" type="checkbox"/> Watch without a seat</label></form>
      ${savedTables.length ? `<section class="saved-tables"><div class="eyebrow">YOUR SAVED TABLES</div>${savedTableCards}<p>Open another table in a new tab to keep games running side by side.</p></section>` : ""}
      <div class="home-footnotes"><span>01–08 PLAYERS</span><span>PRIVATE ROOMS</span><span>YOUR MAPS, YOUR RULES</span></div>
    </div>
    <div class="hero-art"><div class="art-label"><span>THE ARCHIPELAGO</span><span>37° 04′ N</span></div><div class="hero-board">${boardGeometry(createBoard(), { preview: true })}</div><div class="art-note note-top">A good spot<br/><strong>to begin.</strong></div><div class="art-note note-bottom"><span class="mini-dot"></span> THE TIDE IS IN</div><div class="art-orbit orbit-one"></div><div class="art-orbit orbit-two"></div></div>
  </section>
  <section class="home-secondary">
    <div class="section-intro"><div><div class="eyebrow">PICK YOUR ISLAND</div><h2>One table, many ways to play.</h2></div><div><button class="text-button" data-action="open-tutorial">Take the short tutorial ↗</button><button class="text-button" data-action="open-rules">Browse the rulebook ↗</button></div></div>
    <div class="module-grid">${modules}</div>${seafarersScenarioSelector()}${tbScenarioSelector()}${epMissionSelector()}<p class="module-selection-hint"><strong>Next game:</strong> ${escapeHtml(selectedModeSummary())}. These rules are applied when you start a practice table or host a room. Your selection stays saved on this browser.</p>
    <div class="bottom-tools"><div class="tool-copy"><span class="tool-icon">⌘</span><div><strong>Make the map yours</strong><span>Shape a board, check its balance, then share it with one link.</span></div></div><div class="tool-actions"><button class="button secondary" data-action="open-map">Open map editor</button><button class="button quiet" data-action="open-bots">Bot lab</button><button class="button quiet" data-action="open-rules">How to play</button></div></div>
    <div class="module-note">The rulebook summarizes scenarios in our own words and links to official rule PDFs. All five Traders & Barbarians scenarios and The Wonders of Catan have generated playable layouts. Pirate Islands, printed layouts, and several expansion combinations remain in progress; check each mode’s lobby note before starting.</div>
  </section>`;
  if (colorblind) document.body.classList.add("colorblind");
}

function getLobbyPlayerList() {
  const list = [{ playerId: 0, name: playerName, host: true }];
  for (const [playerId, guest] of [...lobbyGuests.entries()].sort((a, b) => a[0] - b[0])) list.push({ playerId, name: guest.name, host: false });
  return list;
}

function beginnerMap() {
  const base = newEditorBoard();
  return { ...base, name: "Beginner island", tiles: base.tiles.map((tile, index) => ({ ...tile, terrain: BEGINNER_TILES[index]?.[0] ?? tile.terrain, number: BEGINNER_TILES[index]?.[1] ?? tile.number })), ports: editorMap.ports };
}

function mapForMode(mode = selectedMode) {
  if (mode === "beginner") return beginnerMap();
  if (mode === "custom") return queryMap ?? editorMap;
  if (mode.startsWith("saved:")) return maps[Number(mode.split(":")[1])];
  return queryMap;
}

function mapHasSea(map) { return Boolean(map?.tiles?.some((tile) => tile.terrain === "sea")); }
function isEPCoastalRoute(board, edgeId) { const edge = board?.edges?.[edgeId]; return Boolean(edge && (edge.tiles.some((tileId) => board.tiles[tileId].terrain === "sea") || edge.tiles.length === 1)); }

function mapForGame() {
  const map = mapForMode();
  if (selectedExtensions.has("explorers_pirates")) return null;
  return selectedExtensions.has("seafarers") && !mapHasSea(map) ? null : map;
}

function renderLobby() {
  setStatus(isOnlineHost ? `ROOM ${peerRoom?.roomCode ?? ""}` : spectatorMode ? "Watching this table" : "Waiting for the host to start the table");
  const players = getLobbyPlayerList();
  const freeSeats = Math.max(0, lobbySeats - players.length);
  const botSeats = isOnlineHost && fillOpenSeatsWithBots ? freeSeats : 0;
  const seafarersSelected = selectedExtensions.has("seafarers");
  const explorersPiratesSelected = selectedExtensions.has("explorers_pirates");
  const availableBoards = explorersPiratesSelected ? [["random", "Land Ho! · generated islands"]] : [
    ["random", seafarersSelected ? "Seafarers archipelago" : "Random island"],
    ["beginner", "Beginner layout"],
    ["custom", "Your custom map"],
    ...maps.map((map, index) => [`saved:${index}`, `Saved · ${map.name ?? `Map ${index + 1}`}`]),
  ];
  const boardOptions = availableBoards.map(([id, label]) => {
    const unavailable = seafarersSelected && id !== "random" && !mapHasSea(mapForMode(id));
    return `<option value="${id}" ${selectedMode === id ? "selected" : ""} ${unavailable ? "disabled" : ""}>${escapeHtml(label)}${unavailable ? " · needs sea hexes" : ""}</option>`;
  }).join("");
  const seatTiles = Array.from({ length: lobbySeats }, (_, index) => {
    const player = players[index];
    const isBotSeat = !player && isOnlineHost && fillOpenSeatsWithBots;
    return `<div class="seat-tile ${player ? "occupied" : isBotSeat ? "bot-seat" : "empty"}"><span class="seat-color" style="--seat-color:${player ? `var(--player-${index})` : isBotSeat ? "var(--forest-2)" : "#62737b"}">${player ? escapeHtml((player.name[0] ?? "?").toUpperCase()) : isBotSeat ? "✦" : "+"}</span><div><strong>${player ? escapeHtml(player.name) : isBotSeat ? `Bot ${botSeats - (lobbySeats - index - 1)}` : "Open seat"}</strong><small>${player?.host ? "HOST · YOU" : player ? "CONNECTED" : isBotSeat ? `BOT · ${lobbySettings.botDifficulty}` : index === 0 ? "TABLE HOST" : "OPEN SEAT"}</small></div><span class="seat-no">0${index + 1}</span></div>`;
  }).join("");
  const modules = EXTENSION_GROUPS.map(moduleCard).join("");
  const isTeam = selectedExtensions.has("teams");
  app.innerHTML = `<section class="lobby-page">
    <div class="page-heading"><div><div class="eyebrow">SET THE TABLE</div><h1>${isOnlineHost ? "Invite your people." : spectatorMode ? "You’re watching." : "You’re on the list."}</h1><p>${isOnlineHost ? "Your room stays private. Share the code and choose a set of rules." : spectatorMode ? "You’ll see the public table once the host starts." : "The host is getting the island ready. You can copy the room code and bring someone along."}</p></div>
      ${peerRoom ? `<div class="room-share"><span>ROOM CODE</span><button class="room-code" data-action="copy-code" title="Copy invite link">${escapeHtml(peerRoom.roomCode)} <span>▢</span></button><small>Tap to copy invite link</small></div>` : ""}</div>
    <div class="lobby-columns"><section class="lobby-panel players-panel"><div class="panel-heading"><div><span class="panel-kicker">01 / SEATS</span><h2>The crew</h2></div><label class="select-wrap"><span>SEATS</span><select id="seat-count" ${!isOnlineHost ? "disabled" : ""}>${[2,3,4,5,6,7,8].map((n) => `<option value="${n}" ${n === lobbySeats ? "selected" : ""}>${n} players</option>`).join("")}</select></label></div><div class="seat-list">${seatTiles}</div><div class="bot-fill"><span class="bot-icon">✦</span><span><strong>${botSeats ? `${botSeats} bot${botSeats === 1 ? "" : "s"} will join` : `${freeSeats} open seat${freeSeats === 1 ? "" : "s"}`}</strong><small>${isOnlineHost ? `Set difficulty to ${lobbySettings.botDifficulty} · change this before starting` : "The host chooses whether bots fill open seats."}</small></span>${isOnlineHost ? `<button class="bot-badge" data-action="toggle-bot-fill">${fillOpenSeatsWithBots ? "BOTS ON" : "ADD BOTS"}</button>` : `<span class="bot-badge">BOT READY</span>`}</div></section>
      <section class="lobby-panel settings-panel"><div class="panel-heading"><div><span class="panel-kicker">02 / HOUSE RULES</span><h2>Set the tone</h2></div></div><div class="setting-grid">
        <label class="setting"><span>Board layout</span><select data-layout>${boardOptions}</select></label>
        <label class="setting"><span>Victory points</span><select data-setting="target">${[8,9,10,11,12,13,14,15,16,17,18].map((n) => `<option ${n === lobbySettings.target ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        <label class="setting"><span>Trade with bank</span><select data-setting="tradeRatio">${[4,3].map((n) => `<option value="${n}" ${n === lobbySettings.tradeRatio ? "selected" : ""}>${n}:1 base</option>`).join("")}</select></label>
        <label class="setting"><span>Discard trigger</span><select data-setting="discardLimit">${[6,7,8,9,10].map((n) => `<option ${n === lobbySettings.discardLimit ? "selected" : ""}>${n} cards</option>`).join("")}</select></label>
        <label class="setting"><span>Turn timer</span><select data-setting="turnTimer">${[[30,"30 seconds"],[60,"1 minute"],[90,"90 seconds"],[120,"2 minutes"],[180,"3 minutes"],[300,"5 minutes"],[0,"Infinite time"]].map(([n,label]) => `<option value="${n}" ${n === lobbySettings.turnTimer ? "selected" : ""}>${label}</option>`).join("")}</select></label>
        <label class="setting"><span>Bot difficulty</span><select data-setting="botDifficulty">${[["easy","Easy"],["normal","Normal"],["hard","Hard"]].map(([id,label])=>`<option value="${id}" ${lobbySettings.botDifficulty===id?"selected":""}>${label}</option>`).join("")}</select></label>
        <label class="setting"><span>Setup</span><select data-setting="setupVariant">${[["standard","Standard placement"],["quick","Quick auto-setup"]].map(([id,label])=>`<option value="${id}" ${lobbySettings.setupVariant===id?"selected":""}>${label}</option>`).join("")}</select></label>
      </div><div class="toggle-list">
        ${[["friendlyRobber","Friendly robber","Robber cannot block a settlement owned by someone with 2 or fewer visible VP."],["balancedDice","Balanced dice deck","Draw from a 36-roll deck with standard dice probabilities."],["noEarlySevens","No early 7s","Keep 7s out of the first two rounds."]].map(([key,title,desc]) => `<label class="toggle-row"><span><strong>${title}</strong><small>${desc}</small></span><input type="checkbox" data-setting="${key}" ${lobbySettings[key] ? "checked" : ""}/><i></i></label>`).join("")}
      </div></section></div>
    <section class="lobby-panel modes-panel"><div class="panel-heading"><div><span class="panel-kicker">03 / RULE MODULES</span><h2>Choose your island</h2></div><span class="selection-note">Some modules can be combined</span></div><div class="module-grid compact-grid">${modules}</div>${seafarersScenarioSelector()}${tbScenarioSelector()}${epMissionSelector()}<p class="module-selection-hint"><strong>Rules for this table:</strong> ${escapeHtml(selectedModeSummary())}. The board, setup, turn actions, and scoring use these modules.</p></section>
    <div class="lobby-footer"><button class="button quiet" data-action="leave-lobby">← Back</button><div class="lobby-bottom-note">${isOnlineHost ? `${players.length} players${botSeats ? ` + ${botSeats} bots` : ""} · ${lobbySeats} seats total` : "You can come back when the game ends."}</div>${isOnlineHost ? `<button class="button primary big" data-action="start-game">Start the table <span>→</span></button>` : `<span class="waiting-pill"><span class="live-dot"></span> Waiting for the host</span>`}</div>
  </section>`;
  if (colorblind) document.body.classList.add("colorblind");
}

function resourceChip(resource, count, muted = false) {
  return `<div class="resource-chip ${resource} ${muted ? "dim" : ""}"><span>${RESOURCE_GLYPHS[resource]}</span><small>${count}</small></div>`;
}

function renderPlayers(state) {
  return state.players.map((player) => {
    const active = state.currentPlayer === player.id && !state.gameOver;
    const cardCount = Object.values(player.resources).reduce((sum, amount) => sum + amount, 0);
    const pointsLabel = state.teams ? `TEAM ${player.team + 1}` : `${visibleScore(player, state)} VP`;
    return `<div class="player-card ${active ? "active" : ""} ${player.id === localPlayerId ? "self" : ""}" style="--player-color:${player.color}"><span class="player-avatar">${escapeHtml(player.name.slice(0, 1).toUpperCase())}</span><span class="player-info"><strong>${escapeHtml(player.name)}${player.id === localPlayerId ? " <small>(you)</small>" : ""}</strong><small>${player.bot ? `BOT · ${player.difficulty}` : player.id === 0 ? "HOST" : "PLAYER"} · ${pointsLabel}</small></span><span class="player-mini-stats"><span title="${player.id === localPlayerId ? `${cardCount} resource cards` : "Opponent's cards are hidden"}">▧ ${player.id === localPlayerId ? cardCount : "••"}</span><span title="${player.structures.length} settlements or cities">⌂ ${player.structures.length}</span></span>${active ? `<span class="turn-tag">TURN</span>` : ""}</div>`;
  }).join("");
}

function visibleScore(player, state) {
  if (state.gameOver || player.id === localPlayerId) return player.points;
  const publicPoints = (entry) => entry.structures.reduce((sum, building) => sum + (building.kind === "city" ? 2 : 1) + (building.metropolis ? 2 : 0), 0) + (state.awardHolders.road === entry.id ? 2 : 0) + (state.awardHolders.army === entry.id ? 2 : 0) + (entry.scenarioVP ?? 0);
  return state.teams ? state.players.filter((entry) => entry.team === player.team).reduce((sum, entry) => sum + publicPoints(entry), 0) : publicPoints(player);
}

function countPips(value) { return "●".repeat(Math.max(0, Math.min(5, value))); }

function renderResources(player) {
  const resources = `<div class="resource-hand">${RESOURCES.map((resource) => `<div class="resource-card ${resource}"><span class="resource-card-icon">${RESOURCE_GLYPHS[resource]}</span><span class="resource-card-name">${RESOURCE_LABELS[resource]}</span><strong>${player.resources[resource]}</strong></div>`).join("")}</div>`;
  const commodities = gameState?.extensions.includes("cities_knights") ? `<div class="resource-hand commodity-hand">${COMMODITIES.map((type) => `<div class="resource-card commodity ${type}"><span class="resource-card-icon">${type === "paper" ? "▤" : type === "cloth" ? "▱" : "◉"}</span><span class="resource-card-name">${type}</span><strong>${player.commodities[type]}</strong></div>`).join("")}</div>` : "";
  const rivers = gameState?.extensions.includes("traders_barbarians") && gameState.expansions.traders_barbarians?.scenario === "rivers";
  const explorersPirates = gameState?.extensions.includes("explorers_pirates");
  const barbarianAttack = gameState?.expansions.traders_barbarians?.scenario === "barbarian_attack";
  const merchantTrains = gameState?.expansions.traders_barbarians?.scenario === "merchant_trains";
  const gold = rivers || explorersPirates || barbarianAttack || merchantTrains;
  const coins = gold ? `<div class="river-coin-line"><span class="river-coin-icon">◉</span><span><b>Gold coins</b><small>${player.coins} in hand · ${gameState.coinBank} in supply</small></span>${(explorersPirates || barbarianAttack || merchantTrains) && myTurn() && ["main", "paired_action"].includes(gameState.phase) && (gameState.phase === "paired_action" || gameState.dice !== null) && player.coins >= 2 && player.coinsUsedThisTurn < 2 ? `<button data-action="open-gold-trade">Spend 2 for a resource →</button>` : ""}</div>` : "";
  const wealth = rivers ? `<div class="river-wealth-status">${gameState.expansions.traders_barbarians.wealthiestId === player.id ? "Wealthiest Catanian · +1 VP" : gameState.expansions.traders_barbarians.poorIds?.includes(player.id) ? "Poorest Catanian · −2 VP" : "Gold race · unique leader +1 VP, tied poorest −2 VP"}</div>` : "";
  return resources + commodities + coins + wealth;
}

function actionButton(action, icon, title, detail, enabled, className = "") {
  const canSelectToInspect = ["mode-road", "mode-bridge", "mode-ship", "mode-move-ship", "mode-load-settler", "mode-harbor", "mode-found-settlement", "mode-settlement", "mode-city", "mode-knight", "mode-activate-knight", "mode-move-knight"].includes(action);
  return `<button class="action-tile ${className} ${enabled ? "available" : "unavailable"}" data-action="${action}" aria-disabled="${enabled ? "false" : "true"}" ${!enabled && !canSelectToInspect ? "disabled" : ""}><span class="action-icon">${icon}</span><span class="action-copy"><strong>${title}</strong><small>${detail}</small></span><span class="action-cost">${enabled ? "↗" : "·"}</span></button>`;
}

function renderCityImprovements(player, active, hasRolled) {
  if (!player) return "";
  let html = '<section class="city-improvements"><strong>City improvements</strong>';
  for (const [track, commodity] of [["science", "paper"], ["trade", "cloth"], ["politics", "coin"]]) {
    const level = player.progressTracks[track] ?? 0;
    const cost = level + 1;
    const enabled = active && hasRolled && player.pieces.cities > 0 && level < 5 && player.commodities[commodity] >= cost;
    html += '<button data-action="improve-track" data-track="' + track + '" ' + (enabled ? "" : "disabled") + '><span>' + track + '</span><b>Level ' + level + '</b><small>Next: ' + cost + ' ' + commodity + '</small></button>';
  }
  html += '<div class="city-wall-actions">';
  for (const building of player.structures.filter((entry) => entry.kind === "city")) {
    const enabled = active && hasRolled && !building.cityWall && player.pieces.cityWalls < 3 && player.resources.brick >= 2;
    html += '<button data-action="build-wall" data-vertex="' + building.vertex + '" ' + (enabled ? "" : "disabled") + '>' + (building.cityWall ? "Wall built" : "Build city wall · 2 brick") + '</button>';
  }
  html += '</div><button class="text-button" data-action="open-progress">✧ Progress cards (' + (player.progressCards?.length ?? 0) + ')</button></section>';
  return html;
}

function enhanceCityKnightsModal() {
  if (!gameState?.extensions.includes("cities_knights") || !["trade", "bank", "discard"].includes(modal?.type)) return;
  const labels = { paper: "Paper", cloth: "Cloth", coin: "Coin" };
  if (modal.type === "trade" || modal.type === "bank") {
    document.querySelectorAll('#trade-form select[name="give"], #trade-form select[name="get"], #bank-form select[name="give"], #bank-form select[name="get"]').forEach((select) => {
      for (const type of COMMODITIES) { const option = document.createElement("option"); option.value = type; option.textContent = labels[type]; select.append(option); }
    });
  }
  if (modal.type === "discard") {
    const form = document.querySelector("#discard-form");
    for (const type of COMMODITIES) {
      const count = myPlayer()?.commodities[type] ?? 0;
      const row = document.createElement("label"); row.className = "discard-row commodity-discard";
      row.innerHTML = '<span>' + labels[type] + ' · ' + count + '</span><input type="number" min="0" max="' + count + '" name="' + type + '" value="0"/>';
      form?.querySelector("button[type=submit]")?.before(row);
    }
  }
}

const PROGRESS_CARD_LABELS = {
  alchemy: "Alchemy", crane: "Crane", engineering: "Engineer", invention: "Inventor", irrigation: "Irrigation", mining: "Mining", medicine: "Medicine", road_building: "Road Building", smithing: "Smithy", commercial_harbor: "Commercial Harbor", guild_dues: "Guild Dues", merchant: "Merchant", merchant_fleet: "Merchant Fleet", resource_monopoly: "Resource Monopoly", trade_monopoly: "Trade Monopoly", diplomacy: "Diplomat", encouragement: "Warlord", espionage: "Spy", intrigue: "Intrigue", sabotage: "Saboteur", taxation: "Bishop", treason: "Deserter", wedding: "Wedding",
};

function progressCardActionForm(cardName) {
  const player = myPlayer();
  const choose = (name, label, options, selectedValue = undefined) => `<label>${label}<select name="${name}">${options.map(([value, text], index) => `<option value="${value}" ${String(value) === String(selectedValue) || (selectedValue === undefined && index === 0) ? "selected" : ""}>${escapeHtml(text)}</option>`).join("")}</select></label>`;
  const tracks = [["science", "Science"], ["trade", "Trade"], ["politics", "Politics"]];
  const cities = player?.structures.filter((building) => building.kind === "city") ?? [];
  const settlements = player?.structures.filter((building) => building.kind === "settlement") ?? [];
  const numberTiles = gameState.board.tiles.filter((tile) => tile.number != null && ![2, 6, 8, 12].includes(tile.number));
  const opponents = gameState.players.filter((entry) => entry.id !== localPlayerId);
  const routes = gameState.players.flatMap((entry) => [...entry.roads.map((edge) => ({ owner: entry, edge, kind: "road" })), ...entry.ships.map((ship) => ({ owner: entry, edge: ship.edge, kind: "ship" }))]).filter(({ owner, edge, kind }) => {
    const current = gameState.board.edges[edge];
    return [current.a, current.b].some((vertexId) => !owner.structures.some((building) => building.vertex === vertexId) && !owner.knights.some((knight) => knight.vertex === vertexId) && !owner.roads.some((id) => id !== edge && [gameState.board.edges[id].a, gameState.board.edges[id].b].includes(vertexId)) && !owner.ships.some((ship) => ship.edge !== edge && [gameState.board.edges[ship.edge].a, gameState.board.edges[ship.edge].b].includes(vertexId)));
  });
  let fields = "";
  if (cardName === "alchemy") fields = choose("total", "Choose the dice total", Array.from({ length: 11 }, (_, index) => [index + 2, String(index + 2)]));
  else if (cardName === "crane") fields = choose("track", "Improve", tracks);
  else if (cardName === "engineering") fields = choose("vertexId", "Build a wall on", cities.filter((building) => !building.cityWall).map((building) => [building.vertex, `City at intersection ${building.vertex + 1}`]));
  else if (cardName === "invention") fields = choose("fromTile", "Move number from", numberTiles.map((tile) => [tile.id, `Hex ${tile.id + 1} · ${tile.number}`])) + choose("toTile", "Move number to", numberTiles.map((tile) => [tile.id, `Hex ${tile.id + 1} · ${tile.number}`]), numberTiles[1]?.id);
  else if (cardName === "medicine") fields = choose("vertexId", "Upgrade settlement", settlements.map((building) => [building.vertex, `Intersection ${building.vertex + 1}`]));
  else if (cardName === "smithing") {
    const knights = player?.knights.filter((knight) => knight.strength < 3 && (knight.strength !== 2 || player.progressTracks.politics >= 3) && player.knights.filter((entry) => entry.strength === knight.strength + 1).length < 2) ?? [];
    fields = choose("vertex1", "Promote a knight", [["", "Choose one"], ...knights.map((knight) => [knight.vertex, `Intersection ${knight.vertex + 1} · strength ${knight.strength}`])]) + choose("vertex2", "Optional second knight", [["", "None"], ...knights.map((knight) => [knight.vertex, `Intersection ${knight.vertex + 1} · strength ${knight.strength}`])]);
  }
  else if (cardName === "commercial_harbor") {
    const eligible = opponents.filter((entry) => COMMODITIES.some((type) => entry.commodities[type] > 0));
    fields = choose("targetId", "Choose a player with a commodity", eligible.map((entry) => [entry.id, entry.name])) + choose("resource", "Give one resource", RESOURCES.map((resource) => [resource, RESOURCE_LABELS[resource]])) + choose("commodity", "Receive this commodity", COMMODITIES.map((type) => [type, type]));
  }
  else if (cardName === "merchant") fields = choose("tileId", "Place merchant on", gameState.board.tiles.filter((tile) => RESOURCE_FOR_TERRAIN[tile.terrain] && player?.structures.some((building) => gameState.board.vertices[building.vertex].tiles.includes(tile.id))).map((tile) => [tile.id, `Hex ${tile.id + 1} · ${RESOURCE_LABELS[RESOURCE_FOR_TERRAIN[tile.terrain]]}`]));
  else if (cardName === "merchant_fleet") fields = choose("cardType", "Trade this card type at 2:1", [...RESOURCES, ...COMMODITIES].map((type) => [type, RESOURCE_LABELS[type] ?? type]));
  else if (cardName === "resource_monopoly") fields = choose("resource", "Collect this resource", RESOURCES.map((type) => [type, RESOURCE_LABELS[type]]));
  else if (cardName === "trade_monopoly") fields = choose("commodity", "Collect this commodity", COMMODITIES.map((type) => [type, type]));
  else if (["guild_dues", "espionage", "wedding"].includes(cardName)) fields = choose("targetId", "Choose a player", opponents.map((entry) => [entry.id, entry.name]));
  else if (cardName === "diplomacy") fields = choose("edgeId", "Choose an open route", routes.map(({ owner, edge, kind }) => [edge, `${owner.name} · ${kind} ${edge + 1}`]));
  else if (["intrigue", "treason"].includes(cardName)) {
    const eligible = gameState.players.filter((entry) => entry.id !== localPlayerId).flatMap((entry) => entry.knights.map((knight) => [knight.vertex, `${entry.name} · intersection ${knight.vertex + 1}`]));
    fields = choose("vertexId", "Choose a knight", eligible);
  }
  else if (cardName === "taxation") fields = choose("tileId", "Move robber to", gameState.board.tiles.filter((tile) => tile.terrain !== "sea" && tile.id !== gameState.board.robber).map((tile) => [tile.id, `Hex ${tile.id + 1}`]));
  return `<form id="progress-action-form" data-card="${cardName}" class="modal-form">${fields}<p class="modal-footnote">${escapeHtml(PROGRESS_CARD_LABELS[cardName] ?? cardName.replaceAll("_", " "))}. Read the rulebook entry for exact card details.</p><button class="button primary" type="submit">Play card →</button></form>`;
}

function wonderCostLabel(cost) {
  return Object.entries(cost ?? {}).map(([resource, count]) => `${count} ${RESOURCE_LABELS[resource] ?? resource}`).join(" · ");
}

function renderWonderPanel() {
  const player = myPlayer();
  if (!player) return "";
  const choices = getWonderChoices(gameState, player.id);
  const canAct = !spectatorMode && !gameState.gameOver && gameState.currentPlayer === player.id
    && ["main", "paired_action", "between_build"].includes(gameState.phase)
    && (gameState.phase !== "main" || gameState.dice !== null);
  const own = choices.find((wonder) => wonder.level > 0);
  const ownerName = (playerId) => gameState.players.find((entry) => entry.id === playerId)?.name ?? "another player";
  const content = own
    ? `<div class="wonder-progress"><div><strong>${escapeHtml(own.name)}</strong><small>Level ${own.level} of 4 · ${wonderCostLabel(own.cost)} per level</small></div>${own.level < 4 ? `<button class="button secondary wonder-build" data-action="build-wonder" ${own.canBuildLevel && canAct ? "" : "disabled"}>Build level ${own.level + 1} →</button>` : `<span class="wonder-complete">Wonder complete</span>`}</div>`
    : `<div class="wonder-choice-list">${choices.map((wonder) => {
      const stateLabel = wonder.claimedBy !== null ? `Claimed by ${escapeHtml(ownerName(wonder.claimedBy))}` : wonder.eligible ? wonder.canStart ? "Ready to begin" : "Requirement met · need resources" : wonder.requirement;
      return `<article class="wonder-choice-card"><div><strong>${escapeHtml(wonder.name)}</strong><small>${escapeHtml(stateLabel)}</small><span>Stage cost · ${wonderCostLabel(wonder.cost)}</span></div><button class="button secondary wonder-start" data-action="start-wonder" data-wonder="${wonder.id}" ${wonder.canStart && canAct ? "" : "disabled"}>Start wonder</button></article>`;
    }).join("")}</div>`;
  return `<section class="side-panel wonders-panel"><div class="panel-heading small-heading"><div><span class="panel-kicker">SEAFARERS · SCENARIO 8</span><h2>The wonder race</h2></div><span class="hand-count">4<small> LEVELS</small></span></div><p>Start on the large island. Your first settlement on each small island earns 1 VP. Finish level 4, or reach ${gameState.settings.target} VP while leading in wonder levels, to win.</p>${content}</section>`;
}

function renderGame() {
  if (!gameState) return renderHome();
  if (!replayViewing) {
    if (["steal", "steal_pirate"].includes(gameState.phase) && gameState.robberOwner === localPlayerId) modal = { type: "steal" };
    else if (modal?.type === "steal") modal = null;
    const rewardPlayer = gameState.phase === "progress_choice" ? gameState.pendingDefenseRewards?.[0] : null;
    if (rewardPlayer === localPlayerId) modal = { type: "defense-progress" };
    else if (modal?.type === "defense-progress") modal = null;
    const goldChoice = gameState.phase === "gold_choice" ? gameState.pendingGoldChoices[0] : null;
    if (goldChoice?.playerId === localPlayerId) modal = { type: "gold-choice", picks: modal?.type === "gold-choice" ? modal.picks : [] };
    else if (modal?.type === "gold-choice") modal = null;
    if (gameState.phase === "discard" && gameState.pendingDiscards.some((entry) => entry.playerId === localPlayerId)) modal = { type: "discard" };
    else if (modal?.type === "discard") modal = null;
    const progressDiscardPlayer = gameState.pendingProgressDiscards?.[0] ?? (gameState.phase === "progress_discard" ? gameState.currentPlayer : null);
    if (gameState.phase === "progress_discard" && progressDiscardPlayer === localPlayerId) modal = { type: "progress-discard" };
    else if (modal?.type === "progress-discard") modal = null;
    if (gameState.phase === "barbarian_card" && gameState.pendingBarbarianCard?.playerId === localPlayerId) modal = { type: "barbarian-card" };
    else if (modal?.type === "barbarian-card") modal = null;
    if (gameState.phase === "wagon_vote" && gameState.currentPlayer === localPlayerId) modal = { type: "wagon-vote" };
    else if (modal?.type === "wagon-vote") modal = null;
    if (!modal && gameState.offers.some((offer) => offer.to === localPlayerId)) modal = { type: "trade" };
  }
  setStatus(gameState.gameOver ? "THE TABLE HAS A WINNER" : `ROUND ${gameState.round + 1} · ${gameState.phase.replaceAll("_", " ").toUpperCase()}`);
  const player = myPlayer();
  const active = myTurn() && !gameState.gameOver && !replayViewing;
  const betweenBuild = gameState.phase === "between_build";
  const pairedAction = gameState.phase === "paired_action";
  const explorersPirates = gameState.extensions.includes("explorers_pirates");
  const epMission = gameState.expansions.explorers_pirates?.mission;
  const pirateLairs = explorersPirates && ["pirate_lairs", "fish_for_catan", "spices_for_catan", "explorers_pirates"].includes(epMission);
  const fishMission = explorersPirates && ["fish_for_catan", "spices_for_catan", "explorers_pirates"].includes(epMission);
  const spiceMission = explorersPirates && ["spices_for_catan", "explorers_pirates"].includes(epMission);
  const epPirateMovePhase = pirateLairs && gameState.phase === "ep_pirate_move";
  const epPiratePlacePhase = pirateLairs && gameState.phase === "ep_pirate_place";
  const movementPhase = explorersPirates && gameState.phase === "movement";
  const barbarianAttack = gameState.expansions.traders_barbarians?.scenario === "barbarian_attack";
  const merchantTrains = gameState.expansions.traders_barbarians?.scenario === "merchant_trains";
  const barbarianMovementPhase = barbarianAttack && gameState.phase === "barbarian_movement";
  const wagonVotePhase = merchantTrains && gameState.phase === "wagon_vote";
  const wagonMovementPhase = false;
  const setup = gameState.phase.startsWith("setup_");
  const isRollPhase = gameState.phase === "main" && gameState.dice === null;
  const hasRolled = gameState.dice !== null;
  const buildWindow = ["main", "paired_action", "between_build"].includes(gameState.phase) && (hasRolled || betweenBuild || pairedAction || gameState.freeRoads > 0);
  const nonRoadBuildWindow = hasRolled || betweenBuild || pairedAction;
  const tradeWindow = gameState.phase === "main" && hasRolled && active;
  const bankWindow = tradeWindow || (pairedAction && active);
  const canRoad = player && (gameState.freeRoads > 0 || canPay(player, "road")) && legalRoads(gameState, localPlayerId).length > 0;
  const rivers = gameState.extensions.includes("traders_barbarians") && gameState.expansions.traders_barbarians?.scenario === "rivers";
  const canBridge = rivers && player && canPay(player, "bridge") && legalBridges(gameState, localPlayerId).length > 0;
  const seafarers = gameState.extensions.includes("seafarers");
  const canReplaceShip = explorersPirates && player?.pieces.ships >= 3 && canPay(player, "ship") && player.ships.some((ship) => legalShips(gameState, localPlayerId, ship.edge).length > 0);
  const canShip = (seafarers || explorersPirates) && player && (explorersPirates ? canPay(player, "ship") : gameState.freeRoads > 0 || canPay(player, "ship")) && (legalShips(gameState, localPlayerId).length > 0 || canReplaceShip);
  const movableShips = (seafarers || explorersPirates) && player ? legalShipMoves(gameState, localPlayerId) : [];
  const canHarbor = explorersPirates && player && player.pieces.harbors < 4 && canPay(player, "harbor") && player.structures.some((building) => building.kind === "settlement" && gameState.board.vertices[building.vertex].edges.some((edgeId) => isEPCoastalRoute(gameState.board, edgeId)));
  const canLoadSettler = explorersPirates && player && player.pieces.settlers > 0 && canPay(player, "settlement") && player.ships.some((ship) => !ship.cargo?.settler && !ship.cargo?.fish && (ship.cargo?.crews ?? 0) + (ship.cargo?.spices ?? 0) === 0 && [gameState.board.edges[ship.edge].a, gameState.board.edges[ship.edge].b].some((vertexId) => player.structures.some((building) => building.kind === "harbor" && building.vertex === vertexId)));
  const canLoadCrew = pirateLairs && player && (player.crewSupply ?? 0) > 0 && canPay(player, "crew") && player.ships.some((ship) => !ship.cargo?.settler && !ship.cargo?.fish && (ship.cargo?.crews ?? 0) + (ship.cargo?.spices ?? 0) < 2 && [gameState.board.edges[ship.edge].a, gameState.board.edges[ship.edge].b].some((vertexId) => player.structures.some((building) => building.kind === "harbor" && building.vertex === vertexId)));
  const canUnloadCrew = pirateLairs && player && player.ships.some((ship) => (ship.cargo?.crews ?? 0) > 0 && gameState.board.edges[ship.edge].tiles.some((tileId) => { const tile = gameState.board.tiles[tileId]; const lair = gameState.expansions.explorers_pirates.pirateLairs?.[tileId]; return gameState.expansions.explorers_pirates.revealedTiles.includes(tileId) && ((lair && !lair.captured && lair.crews.length < 3) || (spiceMission && tile.feature === "spice_farm" && !tile.spiceCrewOwners?.includes(localPlayerId))); }));
  const canLoadFish = fishMission && player && player.ships.some((ship) => !ship.cargo?.settler && (ship.cargo?.fish ?? 0) === 0 && (ship.cargo?.crews ?? 0) === 0 && (ship.cargo?.spices ?? 0) === 0 && gameState.board.edges[ship.edge].tiles.some((tileId) => gameState.board.tiles[tileId].feature === "fish_shoal" && gameState.board.tiles[tileId].fishHaul));
  const canLoadSpice = spiceMission && player && player.ships.some((ship) => !ship.cargo?.settler && (ship.cargo?.spices ?? 0) + (ship.cargo?.crews ?? 0) < 2 && (ship.cargo?.fish ?? 0) === 0 && gameState.board.edges[ship.edge].tiles.some((tileId) => { const tile = gameState.board.tiles[tileId]; return tile.feature === "spice_farm" && tile.spiceCrewOwners?.includes(localPlayerId) && !tile.spiceSackOwners?.includes(localPlayerId) && (tile.spiceSacks ?? 0) > 0; }));
  const canRollFish = fishMission && movementPhase && player && gameState.expansions.explorers_pirates.fishRollTurn !== gameState.turn;
  const dockEdges = new Set(legalExplorerCouncilDockEdges(gameState));
  const canDeliverCargo = fishMission && movementPhase && player && player.ships.some((ship) => (ship.cargo?.fish || ship.cargo?.spices) && dockEdges.has(ship.edge));
  const swiftVoyage = spiceMission ? Math.min(2, gameState.board.tiles.filter((tile) => tile.feature === "spice_farm" && tile.missionAbility === "swift_voyage" && tile.spiceCrewOwners?.includes(localPlayerId)).length) : 0;
  const fastGoldFarmCount = spiceMission && player ? gameState.board.tiles.filter((tile) => tile.feature === "spice_farm" && tile.missionAbility === "fast_gold" && tile.spiceCrewOwners?.includes(localPlayerId)).length : 0;
  const fastGoldUsed = player?.fastGoldUsedTurn === gameState.turn ? (player.fastGoldUsedCount ?? 0) : 0;
  const canFastGold = spiceMission && active && gameState.phase === "main" && hasRolled && fastGoldUsed < (fastGoldFarmCount >= 2 ? 2 : fastGoldFarmCount ? 1 : 0) && gameState.coinBank > 0;
  const battleReadyShips = pirateLairs && movementPhase && player ? legalExplorerPirateBattleShips(gameState, localPlayerId) : [];
  const canFoundSettlement = explorersPirates && player && legalExplorerSettleVertices(gameState, localPlayerId).length > 0;
  const canSettlement = player && canPay(player, "settlement") && legalVertices(gameState, localPlayerId).length > 0;
  const ownSettlement = player?.structures.some((building) => building.kind === "settlement");
  const canCity = !explorersPirates && player && ownSettlement && player.pieces.cities < 4 && canPay(player, "city");
  const citiesKnights = gameState.extensions.includes("cities_knights");
  const fishermen = gameState.extensions.includes("traders_barbarians") && gameState.expansions.traders_barbarians?.scenario === "fishermen";
  const canKnight = citiesKnights && player && player.pieces.knights > 0 && canPay(player, "knight") && legalKnightVertices(gameState, localPlayerId).length > 0;
  const inactiveKnights = player?.knights?.filter((knight) => !knight.active) ?? [];
  const canActivateKnight = citiesKnights && gameState.phase !== "between_build" && inactiveKnights.length > 0 && canPay(player, "activate_knight");
  const movableKnights = citiesKnights && player ? legalKnightMoves(gameState, localPlayerId) : [];
  const knightActionWindow = active && (pairedAction || (gameState.phase === "main" && hasRolled));
  const canChaseRobber = citiesKnights && knightActionWindow && legalKnightRobberVertices(gameState, localPlayerId).length > 0 && legalRobberChaseTiles(gameState).length > 0;
  const canChasePirate = citiesKnights && seafarers && knightActionWindow && legalKnightPirateVertices(gameState, localPlayerId).length > 0 && legalPirateTiles(gameState).length > 0;
  const canDevelopment = !citiesKnights && player && canPay(player, "development") && (gameState.devDeck.length > 0 || gameState.expansions.traders_barbarians?.merchantTrains?.cardDiscard?.length > 0);
  const selectedCostKey = buildMode === "load_crew" ? "crew" : buildMode;
  const selectedCost = buildMode && (COSTS[selectedCostKey] ?? (["settler", "load_settler"].includes(buildMode) ? COSTS.settlement : null)) && !(gameState.freeRoads > 0 && ["road", "ship"].includes(buildMode)) ? Object.entries(COSTS[selectedCostKey] ?? COSTS.settlement) : [];
  const buildCostInfo = selectedCost.length ? `<div class="build-cost-callout"><strong>${buildMode.replaceAll("_", " ")} cost</strong>${selectedCost.map(([resource, count]) => { const have = player?.resources[resource] ?? 0; return `<span class="${have < count ? "short" : ""}">${RESOURCE_GLYPHS[resource]} ${count} ${RESOURCE_LABELS[resource]} <small>(have ${have})</small></span>`; }).join("")}</div>` : "";
  const incoming = gameState.offers.filter((offer) => (offer.to === localPlayerId || offer.to === "anyone") && offer.from !== localPlayerId);
  const played = player?.development.filter((card) => card.type !== "victory_point" && card.boughtTurn < gameState.turn) ?? [];
  const chatMessages = chatTeamOnly && gameState.teams && !spectatorMode ? gameState.messages.filter((message) => message.team === player?.team) : gameState.messages.filter((message) => message.team === null);
  const setupCity = setup && gameState.phase === "setup_settlement" && (gameState.extensions.includes("cities_knights") || barbarianAttack) && gameState.setupIndex >= gameState.players.length;
  const setupRouteVertex = explorersPirates ? gameState.setupVerticesByPlayer?.[localPlayerId]?.settlementVertex : gameState.lastSetupVertex;
  const canStartSetupShip = setup && active && gameState.phase === "setup_road" && seafarers && legalShips(gameState, localPlayerId).some((edgeId) => { const edge = gameState.board.edges[edgeId]; return edge.a === setupRouteVertex || edge.b === setupRouteVertex; });
  const knightPirateMove = gameState.robberMovement === "knight_pirate" || (robberChoice === "pirate" && gameState.robberMovement === "roll");
  const epSetup = explorersPirates && setup;
  const nextPhase = setup
    ? epSetup ? gameState.phase === "setup_settlement" ? gameState.setupIndex < gameState.players.length ? "Choose a harbor settlement" : "Choose a regular settlement" : gameState.phase === "setup_road" ? "Choose a road beside your regular settlement" : "Place your settler ship beside the harbor" : gameState.phase === "setup_settlement" ? setupCity ? "Choose a city spot" : "Choose a settlement spot" : "Choose a road beside your settlement"
    : gameState.phase === "caravan_vote" ? `Caravan vote · ${gameState.players.find((entry) => entry.id === gameState.currentPlayer)?.name ?? "A player"} chooses a path`
    : pairedAction ? "Paired player action — build or bank trade"
    : betweenBuild ? "Build one item between turns, or pass"
    : movementPhase ? active ? "Move ships and found island settlements" : `${gameState.players.find((entry) => entry.id === gameState.currentPlayer)?.name ?? "A player"} is exploring`
    : epPirateMovePhase ? active ? "Choose a remote sea hex for your pirate ship" : `${gameState.players.find((entry) => entry.id === gameState.currentPlayer)?.name ?? "A player"} is activating a pirate ship`
    : epPiratePlacePhase ? active ? "Place your pirate ship after a successful chase" : `${gameState.players.find((entry) => entry.id === gameState.currentPlayer)?.name ?? "A player"} is placing a pirate ship`
    : barbarianMovementPhase ? active ? "Move your knights, then resolve coastal battles" : `${gameState.players.find((entry) => entry.id === gameState.currentPlayer)?.name ?? "A player"} is moving knights`
    : wagonVotePhase ? active ? "Choose where the wagon joins the train" : `${gameState.players.find((entry) => entry.id === gameState.currentPlayer)?.name ?? "A player"} is voting on the wagon`
    : gameState.phase === "discard" ? "Discard cards, then move the robber"
    : gameState.phase === "gold_choice" ? "Choose your resource cards from the gold field"
    : gameState.phase === "progress_choice" ? `${gameState.players.find((entry) => entry.id === gameState.pendingDefenseRewards?.[0])?.name ?? "A player"} chooses a defense reward`
    : gameState.phase === "progress_discard" && gameState.pendingProgressDiscards?.length ? `${gameState.players.find((entry) => entry.id === gameState.pendingProgressDiscards[0])?.name ?? "A player"} returns a progress card`
    : gameState.phase === "knight_displace" ? gameState.currentPlayer === localPlayerId ? "Move your displaced knight to an empty intersection on your roads" : `${gameState.players.find((entry) => entry.id === gameState.currentPlayer)?.name ?? "A player"} must relocate a displaced knight`
    : gameState.phase === "move_robber" ? `Move the ${knightPirateMove ? "pirate to a sea hex" : "robber to a land hex"}`
    : ["steal", "steal_pirate"].includes(gameState.phase) ? gameState.robberMovement === "barbarian_seven" ? "Choose a player to lose one resource" : "Choose an adjacent player to rob"
    : gameState.gameOver ? "The game is complete"
    : active ? (isRollPhase ? "Your turn — roll the dice" : "Your turn — build, trade, or pass")
    : `${gameState.players.find((entry) => entry.id === gameState.currentPlayer)?.name ?? "A player"} is up`;
  const visibleAlerts = gameState.phase === "discard" ? gameState.pendingDiscards.map((entry) => `<span>${escapeHtml(gameState.players[entry.playerId].name)} discards ${entry.count}</span>`).join("") : "";
  const pirateChooser = gameState.phase === "move_robber" && seafarers && gameState.robberMovement === "roll" && gameState.robberOwner === localPlayerId ? `<div class="robber-choice-controls"><span>Move:</span><button class="${robberChoice === "robber" ? "chosen" : ""}" data-action="choose-robber">Robber on land</button><button class="${robberChoice === "pirate" ? "chosen" : ""}" data-action="choose-pirate">Pirate at sea</button></div>` : "";
  const camelVote = gameState.phase === "caravan_vote" ? gameState.expansions.traders_barbarians.caravanVote : null;
  const camelPaths = camelVote && active ? legalCamelPaths(gameState) : [];
  const caravanVotePanel = camelVote ? active ? `<form id="caravan-vote-form" class="caravan-vote-panel"><div><strong>Choose the next camel path</strong><small>Vote ${camelVote.index + 1} of ${camelVote.order.length}. Bid wool and/or grain for influence.</small></div><label>Path<select name="edgeId">${camelPaths.map((path) => `<option value="${path.edgeId}">Caravan ${path.routeIndex + 1} · edge ${path.edgeId + 1}</option>`).join("")}</select></label><label>Wool<input name="wool" type="number" min="0" max="${player?.resources.sheep ?? 0}" value="0"/></label><label>Grain<input name="grain" type="number" min="0" max="${player?.resources.wheat ?? 0}" value="0"/></label><button class="button primary" type="submit">Cast vote →</button></form>` : `<div class="caravan-vote-panel waiting"><strong>${escapeHtml(gameState.players.find((entry)=>entry.id===gameState.currentPlayer)?.name ?? "A player")} is voting on the caravan path.</strong><small>Bid totals and choices are revealed when the voting round ends.</small></div>` : "";
  const shipActions = [];
  if (seafarers || explorersPirates) {
    shipActions.push(actionButton("mode-ship", "⛵", "Ship", explorersPirates && player?.pieces.ships >= 3 ? "Choose a ship to replace · 1 lumber · 1 wool" : "1 lumber · 1 wool", active && buildWindow && canShip, buildMode === "ship" ? "chosen" : ""));
    if (explorersPirates) {
      shipActions.push(actionButton("mode-load-settler", "♙", "Load settler", "1 each: lumber, brick, wool, grain", active && buildWindow && canLoadSettler, buildMode === "load_settler" ? "chosen" : ""));
      shipActions.push(actionButton("mode-harbor", "⚓", "Harbor settlement", "Upgrade · 2 grain · 2 ore", active && buildWindow && canHarbor, buildMode === "harbor" ? "chosen" : ""));
      for (const harbor of player?.structures.filter((building) => building.kind === "harbor") ?? []) {
        const basin = harbor.cargo ?? { settler: false, crews: 0, fish: 0, spices: 0 };
        const smallCargo = (basin.crews ?? 0) + (basin.spices ?? 0);
        const emptyForLarge = !basin.settler && !(basin.fish > 0) && smallCargo === 0;
        const roomForSmall = !basin.settler && !(basin.fish > 0) && smallCargo < 2;
        if (active && buildWindow && (player?.pieces.settlers ?? 0) > 0 && canPay(player, "settlement") && emptyForLarge) shipActions.push(`<button class="action-tile ep-cargo-transfer" data-action="build-ep-settler" data-vertex="${harbor.vertex}"><span class="action-icon">♙</span><span><b>Build settler in basin</b><small>Harbor ${harbor.vertex + 1} · settlement cost</small></span></button>`);
        if (pirateLairs && active && buildWindow && (player?.crewSupply ?? 0) > 0 && canPay(player, "crew") && roomForSmall) shipActions.push(`<button class="action-tile ep-cargo-transfer" data-action="build-ep-crew" data-vertex="${harbor.vertex}"><span class="action-icon">♟</span><span><b>Build crew in basin</b><small>Harbor ${harbor.vertex + 1} · 1 wool · 1 ore</small></span></button>`);
      }
    }
    if (pirateLairs) {
      shipActions.push(actionButton("mode-load-crew", "♟", "Build crew", "1 wool · 1 ore · into a basin or adjacent ship · 2 small pieces", active && buildWindow && canLoadCrew, buildMode === "load_crew" ? "chosen" : ""));
      shipActions.push(actionButton("mode-unload-crew", "⚔", spiceMission ? "Send crew ashore" : "Send crew to lair", "Movement phase · click a revealed lair or village", active && movementPhase && canUnloadCrew, buildMode === "unload_crew" ? "chosen" : ""));
      shipActions.push(actionButton("mode-chase-ep-pirate", "⚓", "Chase pirate", "Unmoved ship beside pirate · roll a 6", active && movementPhase && battleReadyShips.length > 0, buildMode === "chase_ep_pirate" ? "chosen" : ""));
    }
    if (fishMission) {
      shipActions.push(actionButton("roll-ep-fish", "⚄", "Roll for fish", "Once per turn during movement", active && canRollFish));
      shipActions.push(actionButton("mode-load-fish", "🐟", "Load fish", "Choose ship, then a shoal with a haul", active && movementPhase && canLoadFish, buildMode === "load_fish" ? "chosen" : ""));
      shipActions.push(actionButton("mode-deliver-cargo", "↗", "Deliver cargo", "Choose a loaded ship touching a marked dock", active && movementPhase && canDeliverCargo, buildMode === "deliver_cargo" ? "chosen" : ""));
    }
    if (spiceMission) shipActions.push(actionButton("mode-load-spice", "✿", "Load spice", "Choose ship, then a village with your crew", active && movementPhase && canLoadSpice, buildMode === "load_spice" ? "chosen" : ""));
    if (spiceMission && swiftVoyage && player?.resources.sheep > 0 && movementPhase) {
      for (const ship of player.ships.filter((entry) => entry.swiftVoyageBoostTurn !== gameState.turn && (entry.movementLeft ?? 0) <= 2 && (entry.movementLeft ?? 0) + Math.max(0, (entry.routesVisitedThisTurn?.length ?? 1) - 1) + 2 <= 8)) {
        shipActions.push(`<button class="action-tile ep-swift-boost" data-action="boost-ep-ship" data-edge="${ship.edge}"><span class="action-icon">↗</span><span><b>Swift Voyage +2</b><small>Ship ${ship.edge + 1} · 1 wool</small></span></button>`);
      }
    }
    if (explorersPirates && movementPhase && active && player) {
      for (const ship of player.ships) {
        const edge = gameState.board.edges[ship.edge];
        for (const vertexId of [edge.a, edge.b]) {
          const harbor = player.structures.find((building) => building.kind === "harbor" && building.vertex === vertexId);
          if (!harbor) continue;
          const stored = harbor.cargo ?? { fish: 0, spices: 0 };
          const shipCargo = ship.cargo ?? {};
          const shipHasCargo = Boolean(shipCargo.settler || shipCargo.crews || shipCargo.fish || shipCargo.spices);
          const harborHasCargo = Boolean(stored.settler || stored.crews || stored.fish || stored.spices);
          const shipKind = shipCargo.settler ? "settler" : shipCargo.fish ? "fish" : shipCargo.crews ? "crew" : "spices";
          if (shipHasCargo && harborHasCargo) shipActions.push(`<button class="action-tile ep-cargo-transfer" data-action="ep-cargo-transfer" data-edge="${ship.edge}" data-vertex="${vertexId}" data-kind="${shipKind}" data-direction="swap"><span class="action-icon">⇄</span><span><b>Swap cargo</b><small>Ship ${ship.edge + 1} · Harbor ${vertexId + 1}</small></span></button>`);
          const harborSmall = (stored.crews ?? 0) + (stored.spices ?? 0);
          const shipSmall = (shipCargo.crews ?? 0) + (shipCargo.spices ?? 0);
          const harborEmptyLarge = !stored.settler && !(stored.fish > 0) && harborSmall === 0;
          const shipEmptyLarge = !shipCargo.settler && !(shipCargo.fish > 0) && shipSmall === 0;
          const harborCanTakeSmall = !stored.settler && !(stored.fish > 0) && harborSmall < 2;
          const shipCanTakeSmall = !shipCargo.settler && !(shipCargo.fish > 0) && shipSmall < 2;
          if (shipCargo.settler && harborEmptyLarge) shipActions.push(`<button class="action-tile ep-cargo-transfer" data-action="ep-cargo-transfer" data-edge="${ship.edge}" data-vertex="${vertexId}" data-kind="settler" data-direction="store"><span class="action-icon">♙</span><span><b>Store settler</b><small>Ship ${ship.edge + 1} · Harbor ${vertexId + 1}</small></span></button>`);
          if (stored.settler && shipEmptyLarge) shipActions.push(`<button class="action-tile ep-cargo-transfer" data-action="ep-cargo-transfer" data-edge="${ship.edge}" data-vertex="${vertexId}" data-kind="settler" data-direction="load"><span class="action-icon">♙</span><span><b>Load basin settler</b><small>Ship ${ship.edge + 1} · Harbor ${vertexId + 1}</small></span></button>`);
          if ((shipCargo.crews ?? 0) > 0 && harborCanTakeSmall) shipActions.push(`<button class="action-tile ep-cargo-transfer" data-action="ep-cargo-transfer" data-edge="${ship.edge}" data-vertex="${vertexId}" data-kind="crew" data-direction="store"><span class="action-icon">♟</span><span><b>Store crew</b><small>Ship ${ship.edge + 1} · Harbor ${vertexId + 1}</small></span></button>`);
          if ((stored.crews ?? 0) > 0 && shipCanTakeSmall) shipActions.push(`<button class="action-tile ep-cargo-transfer" data-action="ep-cargo-transfer" data-edge="${ship.edge}" data-vertex="${vertexId}" data-kind="crew" data-direction="load"><span class="action-icon">♟</span><span><b>Load basin crew</b><small>Ship ${ship.edge + 1} · Harbor ${vertexId + 1}</small></span></button>`);
          if (shipCargo.fish > 0 && harborEmptyLarge) shipActions.push(`<button class="action-tile ep-cargo-transfer" data-action="ep-cargo-transfer" data-edge="${ship.edge}" data-vertex="${vertexId}" data-kind="fish" data-direction="store"><span class="action-icon">🐟</span><span><b>Store fish</b><small>Ship ${ship.edge + 1} · Harbor ${vertexId + 1}</small></span></button>`);
          if (shipCargo.spices > 0 && harborCanTakeSmall) shipActions.push(`<button class="action-tile ep-cargo-transfer" data-action="ep-cargo-transfer" data-edge="${ship.edge}" data-vertex="${vertexId}" data-kind="spices" data-direction="store"><span class="action-icon">✿</span><span><b>Store spice</b><small>Ship ${ship.edge + 1} · Harbor ${vertexId + 1}</small></span></button>`);
          if (stored.fish > 0 && shipEmptyLarge) shipActions.push(`<button class="action-tile ep-cargo-transfer" data-action="ep-cargo-transfer" data-edge="${ship.edge}" data-vertex="${vertexId}" data-kind="fish" data-direction="load"><span class="action-icon">🐟</span><span><b>Load stored fish</b><small>Ship ${ship.edge + 1} · Harbor ${vertexId + 1}</small></span></button>`);
          if (stored.spices > 0 && shipCanTakeSmall) shipActions.push(`<button class="action-tile ep-cargo-transfer" data-action="ep-cargo-transfer" data-edge="${ship.edge}" data-vertex="${vertexId}" data-kind="spices" data-direction="load"><span class="action-icon">✿</span><span><b>Load stored spice</b><small>Ship ${ship.edge + 1} · Harbor ${vertexId + 1}</small></span></button>`);
        }
      }
    }
    shipActions.push(actionButton("mode-move-ship", "↗", "Move ship", explorersPirates ? "Up to 4 sea routes in movement phase" : "Move one open ship", active && (explorersPirates ? movementPhase : hasRolled) && movableShips.length > 0, buildMode === "move_ship" ? "chosen" : ""));
    if (explorersPirates) shipActions.push(actionButton("mode-found-settlement", "⌂", "Found settlement", "From a settler ship · movement phase", active && movementPhase && canFoundSettlement, buildMode === "found_settlement" ? "chosen" : ""));
  }
  const barbarianMoveActions = barbarianMovementPhase ? `${actionButton("mode-barbarian-move3", "♞", "Move knight", "Up to 3 connected edges", active && player?.barbarianKnights?.some((knight) => knight.movedTurn !== gameState.turn), buildMode === "barbarian_move_3" ? "chosen" : "")}${actionButton("mode-barbarian-move5", "♞", "Move 5", "Spend 1 grain · up to 5 edges", active && (player?.resources.wheat ?? 0) > 0 && player?.barbarianKnights?.some((knight) => knight.movedTurn !== gameState.turn), buildMode === "barbarian_move_5" ? "chosen" : "")}` : "";
  const fastGoldActions = canFastGold ? `<div class="ep-fast-gold"><span>Fast Gold · sell one resource for 1 gold</span>${RESOURCES.filter((resource) => player.resources[resource] > 0).map((resource) => `<button data-action="ep-fast-gold" data-resource="${resource}">${RESOURCE_GLYPHS[resource]} ${RESOURCE_LABELS[resource]}</button>`).join("")}</div>` : "";
  app.innerHTML = `<section class="game-page">
    <div class="game-toolbar"><div class="game-title"><div class="eyebrow">${replayViewing ? "REPLAY · READ ONLY" : spectatorMode ? "SPECTATING THE TABLE" : "THE TABLE IS LIVE"}</div><h1>${gameState.gameOver ? "Well played." : "The island awaits."}</h1></div><div class="game-toolbar-actions">${peerRoom ? `<button class="room-chip" data-action="copy-code"><span class="live-dot"></span> ${escapeHtml(peerRoom.roomCode)} <b>▢</b></button>` : `<span class="practice-chip">PRACTICE TABLE</span>`}<button class="button secondary new-table-button" data-action="new-table-tab" title="Open another game in a new tab">＋ New table</button>${replayViewing ? `<button class="button quiet" data-action="close-replay">Close replay</button>` : `${spectatorMode || (peerRoom && !peerRoom.isHost) ? `<button class="icon-btn small" data-action="leave-game" title="Leave table">↩</button>` : ""}<button class="icon-btn small" data-action="save-game" title="Save game">↧</button><button class="icon-btn small" data-action="open-replay" title="Watch replay">⟲</button><button class="icon-btn small" data-action="export-log" title="Export game log">⇧</button><button class="icon-btn small" data-action="open-rules" title="Rules">?</button>`}</div></div>
     <div class="score-ribbon">${gameState.players.map((entry) => `<div class="score-item ${entry.id === gameState.currentPlayer ? "scoring-active" : ""}" style="--player-color:${entry.color}"><span class="score-dot"></span><span>${escapeHtml(entry.name)}${rivers || explorersPirates || barbarianAttack || merchantTrains ? `<small class="score-coins">◉ ${entry.coins} gold</small>` : ""}</span><strong>${visibleScore(entry,gameState)}<small> VP</small></strong></div>`).join("")}<div class="score-goal"><span>${gameState.extensions.includes("seafarers") && gameState.settings.seafarersScenario === "wonders_of_catan" ? "WONDER RACE" : "FIRST TO"}</span><strong>${gameState.settings.target}<small>${gameState.settings.seafarersScenario === "wonders_of_catan" ? " VP + LEAD" : " VP"}</small></strong></div></div>
    <div class="game-columns"><section class="board-panel"><div class="board-panel-top"><div><span class="panel-kicker">${escapeHtml(gameModeLabel())}</span><h2>Island board</h2></div><div class="dice-display">${pairedAction ? `<span class="dice-placeholder">Ⅱ</span><small>PAIRED ACTION</small>` : hasRolled ? `<span class="dice-face">${gameState.dice}</span><small>ROLL TOTAL</small>` : `<span class="dice-placeholder">⚄</span><small>WAITING FOR ROLL</small>`}</div></div>
      <div class="board-view-dock"><div class="board-dock-actions"><button class="board-dock-button board-dock-trade" data-action="open-trade" ${tradeWindow ? "" : "disabled"}><span>⇄</span> Trade</button><button class="board-dock-button" data-action="open-bank" ${bankWindow ? "" : "disabled"}><span>⚓</span> Bank / port</button><button class="board-dock-button" data-action="open-cards"><span>✧</span> Cards</button><button class="board-dock-button" data-action="open-build-menu"><span>⌂</span> Build</button></div><div class="board-zoom-controls" aria-label="Board zoom controls"><button data-action="zoom-map" data-step="-1" aria-label="Zoom out">−</button><span id="board-zoom-level">100%</span><button data-action="zoom-map" data-step="1" aria-label="Zoom in">+</button><button data-action="reset-map-view" aria-label="Reset board view" title="Reset board view">⌖</button></div></div>
      <div class="board-wrap">${boardGeometry(gameState.board)}<div class="map-compass"><span>N</span><i>↗</i></div></div>
      ${pirateChooser}
      ${caravanVotePanel}
      <div class="board-legend"><span class="legend-status"><i class="${active ? "your-turn" : "their-turn"}"></i>${escapeHtml(nextPhase)}</span>${barbarianAttack ? `<span class="knight-edge-legend"><i style="color:#9278cc">1/6</i> Purple · <i style="color:#6b9b73">2/5</i> Green · <i style="color:#a87855">3/4</i> Brown knight edges</span>` : ""}${visibleAlerts ? `<span class="alert-inline">${visibleAlerts}</span>` : ""}${gameState.extensions.includes("fog") ? `<button class="why-link" data-action="toggle-fog">${fogViewEnabled ? "Hide unexplored tiles" : "Show unexplored tiles"}</button>` : ""}<button class="why-link" data-action="why-build">Why can’t I build here?</button></div>
        <div class="build-toolbar">${setup ? `<div class="setup-hint"><span class="setup-count">${String(gameState.setupIndex + 1).padStart(2, "0")}<small>/${gameState.setupOrder.length}</small></span><span><strong>${escapeHtml(gameState.phase === "setup_road" && buildMode === "setup_ship" ? "Choose a ship beside your settlement" : nextPhase)}</strong><small>${citiesKnights && setupCity ? "This is your starting city. It receives one resource for each adjacent productive hex." : "Click a highlighted " + (gameState.phase === "setup_settlement" ? "intersection" : gameState.phase === "setup_ship" || (gameState.phase === "setup_road" && buildMode === "setup_ship") ? "sea route" : "road edge") + " on the board."}</small>${gameState.phase === "setup_road" && active && seafarers ? `<span class="setup-route-options"><button class="button quiet ${buildMode === "setup_ship" ? "chosen" : ""}" data-action="setup-route-road">Road</button><button class="button quiet ${buildMode === "setup_ship" ? "" : "chosen"}" data-action="setup-route-ship" ${canStartSetupShip ? "" : "disabled"}>Ship</button></span>` : ""}</span></div>` : `<button class="roll-button ${isRollPhase && active ? "roll-ready" : ""}" data-action="roll" ${active && isRollPhase ? "" : "disabled"}><span class="roll-icon">⚄</span><span><strong>${pairedAction ? "Paired player action" : betweenBuild ? "Between-turn build" : movementPhase ? "Ship movement phase" : barbarianMovementPhase ? "Knight movement phase" : wagonMovementPhase ? "Wagon movement phase" : isRollPhase ? "Roll the dice" : gameState.gameOver ? "Game over" : hasRolled ? `Rolled ${gameState.dice}` : "Waiting"}</strong><small>${pairedAction ? "Build or trade with the bank." : betweenBuild ? "One build per seat at 7–8 players" : movementPhase ? "Move ships, found settlements, or finish movement." : barbarianMovementPhase ? "Move each knight once, then resolve the coastal battles." : wagonMovementPhase ? `${player?.wagonMovementLeft ?? 0} movement points · click a highlighted intersection` : isRollPhase && active ? "Let the island decide" : "One roll begins each turn"}</small></span><span class="roll-arrow">${pairedAction || betweenBuild || movementPhase || barbarianMovementPhase || wagonMovementPhase ? "✦" : "→"}</span></button><div class="build-actions">
        ${barbarianMoveActions}${actionButton("mode-road", "╱", "Road", gameState.freeRoads > 0 ? "Free build available" : "1 lumber · 1 brick", active && buildWindow && canRoad, buildMode === "road" ? "chosen" : "")}
        ${rivers ? actionButton("mode-bridge", "⟟", "Bridge", "2 brick · 1 lumber · +3 gold", active && buildWindow && canBridge, buildMode === "bridge" ? "chosen" : "") : ""}
        ${shipActions.join("")}${fastGoldActions}
        ${!explorersPirates ? actionButton("mode-settlement", "⌂", "Settlement", "1 each: wood, brick, wool, grain", active && nonRoadBuildWindow && canSettlement, buildMode === "settlement" ? "chosen" : "") : ""}
        ${!explorersPirates ? actionButton("mode-city", "⌂", "City", "2 grain · 3 ore", active && nonRoadBuildWindow && canCity, buildMode === "city" ? "chosen" : "") : ""}
        ${citiesKnights ? `${actionButton("mode-knight", "♞", "Build knight", "1 wool · 1 ore", active && nonRoadBuildWindow && canKnight, buildMode === "knight" ? "chosen" : "")}${actionButton("mode-activate-knight", "♞", "Activate knight", "1 grain", active && nonRoadBuildWindow && canActivateKnight, buildMode === "activate_knight" ? "chosen" : "")}${actionButton("mode-move-knight", "♞", "Move knight", "Active · along your routes", active && hasRolled && movableKnights.length > 0, buildMode === "move_knight" ? "chosen" : "")}${actionButton("mode-chase-robber", "♞", "Chase robber", "Active knight beside robber", canChaseRobber, buildMode === "chase_robber" ? "chosen" : "")}${seafarers ? actionButton("mode-chase-pirate", "♞", "Chase pirate", "Active knight beside pirate", canChasePirate, buildMode === "chase_pirate" ? "chosen" : "") : ""}` : explorersPirates ? "" : `${actionButton("buy-development", "✧", "Development card", barbarianAttack ? "Scenario cards play immediately · 1 wool · 1 grain · 1 ore" : "1 wool · 1 grain · 1 ore", active && !betweenBuild && (hasRolled || pairedAction) && canDevelopment)}`}
       </div>${buildCostInfo}<div class="turn-controls">${betweenBuild || (!pairedAction && gameState.phase !== "main") ? "" : `${pairedAction ? "" : `<button class="text-button" data-action="open-trade" ${tradeWindow ? "" : "disabled"}>⇄ Trade</button>`}<button class="text-button" data-action="open-bank" ${bankWindow ? "" : "disabled"}>⚓ Bank / port</button>${!citiesKnights && played.length ? `<button class="text-button" data-action="open-cards">✧ Play card (${played.length})</button>` : ""}`}${wagonMovementPhase && (player?.resources.wheat ?? 0) > 0 && player?.wagonWheatUsedTurn !== gameState.turn ? `<button class="text-button" data-action="boost-wagon" ${active ? "" : "disabled"}>Spend grain · +2 wagon MP</button>` : ""}<button class="end-turn" data-action="${betweenBuild ? "pass-between-build" : movementPhase ? "finish-movement" : barbarianMovementPhase ? "finish-barbarian-movement" : wagonMovementPhase ? "finish-wagon-movement" : "end-turn"}" ${!active || (!hasRolled && !betweenBuild && !pairedAction && !movementPhase && !wagonMovementPhase) || (!betweenBuild && !pairedAction && !movementPhase && !barbarianMovementPhase && !wagonMovementPhase && gameState.phase !== "main") ? "disabled" : ""}>${betweenBuild ? "Pass build →" : pairedAction ? "End action →" : movementPhase ? "Finish movement →" : barbarianMovementPhase ? "Resolve coast →" : wagonMovementPhase ? player?.wagonExtraMoves > 0 ? "Use Swift Journey →" : "Finish wagon move →" : barbarianAttack ? "Move knights →" : explorersPirates ? "Begin movement →" : "End turn →"}</button></div>`}</div>
      <div class="players-strip">${renderPlayers(gameState)}</div>
    </section><aside class="side-column"><section class="side-panel hand-panel"><div class="panel-heading small-heading"><div><span class="panel-kicker">${spectatorMode ? "WATCHING AS" : "YOUR INVENTORY"}</span><h2>${escapeHtml(player?.name ?? (spectatorMode ? "Spectator" : "Player"))}</h2></div><span class="hand-count">${Object.values(player?.resources ?? {}).reduce((a,b)=>a+b,0)}<small> CARDS</small></span></div>${player ? renderResources(player) : ""}${gameState.extensions.includes("seafarers") && gameState.settings.seafarersScenario === "cloth_for_catan" ? `<div class="fish-inventory cloth-inventory"><div><span>VILLAGE CLOTH</span><small>${player?.cloth ?? 0} tokens · ${gameState.expansions.seafarers.generalCloth} in reserve</small></div></div>` : ""}${gameState.extensions.includes("seafarers") && gameState.settings.seafarersScenario === "forgotten_tribe" && player ? `<div class="fish-inventory"><div><span>STORED PORTS</span><small>${gameState.expansions.seafarers.pendingPorts?.[player.id]?.length ?? 0} waiting for a coastal settlement</small></div></div>` : ""}${fishermen && player ? `<div class="fish-inventory"><div><span>FISH TOKENS</span><small>${player.fishTokens.length}/7 · ${player.fishTokens.join(" · ") || "none"}</small></div>${player.oldBoot ? `<span class="old-boot-chip" title="Your winning target is +1 VP">OLD BOOT · +1 VP</span>` : ""}${!spectatorMode && active && ["main","paired_action"].includes(gameState.phase) && player.fishTokens.length ? `<button data-action="open-fish">Spend fish →</button>` : ""}${!spectatorMode && active && gameState.phase === "main" && player.fishReplacementAvailable && player.fishTokens.length === 7 ? `<button data-action="open-fish-replace">Replace one fish →</button>` : ""}${!spectatorMode && active && gameState.phase === "main" && player.oldBoot ? `<button data-action="open-boot">Pass the Old Boot →</button>` : ""}</div>` : ""}<div class="pieces-line"><span><i class="piece-road" style="--player-color:${player?.color}"></i> Roads <b>${player?.pieces.roads ?? "—"}/15</b></span><span><i class="piece-house" style="--player-color:${player?.color}"></i> Settlements <b>${player?.pieces.settlements ?? "—"}/5</b></span><span><i class="piece-city" style="--player-color:${player?.color}"></i> Cities <b>${player?.pieces.cities ?? "—"}/4</b></span></div>${barbarianAttack ? `<div class="dev-hand"><div><span>KNIGHTS & PRISONERS</span><small>${player?.barbarianKnights?.length ?? 0} knights on board · ${player?.pieces.knights ?? 6} in supply · ${player?.prisoners ?? 0} prisoners</small></div><small>${Math.floor((player?.prisoners ?? 0)/2)} VP</small></div>` : ""}<div class="awards-line">${gameState.awardHolders.road === localPlayerId ? `<span>↗ LONGEST ROAD</span>` : ""}${!citiesKnights && !barbarianAttack && gameState.awardHolders.army === localPlayerId ? `<span>✧ LARGEST ARMY</span>` : ""}${!gameState.awardHolders.road && (!gameState.awardHolders.army || citiesKnights || barbarianAttack) ? `<small>${citiesKnights ? "Largest Army is not awarded in Cities & Knights." : barbarianAttack ? "Every two captured barbarians are worth one victory point." : spectatorMode ? "Awards add two points to their holder." : "Earn 2 bonus points with the longest road or largest army."}</small>` : ""}</div>${citiesKnights ? `<div class="dev-hand"><div><span>KNIGHTS</span><small>${player?.knights?.length ?? 0} on the island · ${player?.pieces.knights ?? 6} in supply</small></div><small>${player?.knights?.filter((knight) => knight.active).length ?? 0} active</small></div>` : barbarianAttack ? `<div class="dev-hand"><div><span>DEVELOPMENT CARDS</span><small>Buy and play immediately · ${gameState.devDeck.length} left</small></div></div>` : `<div class="dev-hand"><div><span>DEVELOPMENT CARDS</span><small>${player?.development.length ?? (spectatorMode ? "hidden" : 0)} in hand</small></div>${spectatorMode ? "" : `<button data-action="open-cards">View cards →</button>`}</div>`}</section>
     ${!spectatorMode && incoming.length ? `<section class="side-panel trade-inbox-panel"><div class="panel-heading small-heading"><div><span class="panel-kicker">PLAYER TRADE</span><h2>Deals waiting</h2></div><span class="hand-count">${incoming.length}<small> OFFER${incoming.length===1?"":"S"}</small></span></div><div class="incoming-trades">${incoming.map((offer)=>`<div class="trade-offer"><span><b>${escapeHtml(gameState.players.find((entry)=>entry.id===offer.from)?.name ?? "Player")}</b> offers ${offer.giveCount} ${escapeHtml(RESOURCE_LABELS[offer.give] ?? offer.give)} for ${offer.getCount} ${escapeHtml(RESOURCE_LABELS[offer.get] ?? offer.get)}</span><span><button data-action="accept-trade" data-offer="${offer.id}">Accept</button><button data-action="decline-trade" data-offer="${offer.id}">Decline</button></span></div>`).join("")}</div><p class="trade-inbox-note">Bots keep playing while you decide. Bot offers last one full round; other offers end with their sender’s turn.</p></section>` : ""}
     ${merchantTrains ? `<section class="side-panel wagon-panel"><div class="panel-heading small-heading"><div><span class="panel-kicker">MERCHANT TRAINS</span><h2>${gameState.expansions.traders_barbarians.merchantTrains.wagons.length} wagons on the board</h2></div><span class="hand-count">${gameState.expansions.traders_barbarians.merchantTrains.wagonSupply}<small> LEFT</small></span></div><p>A settlement or city built during your action phase earns one wagon. At turn end, players vote on its place with wool and grain.</p><p>Wagons on road edges count toward Longest Road. A building between two wagons gains one point.</p></section>` : ""}
     ${gameState.extensions.includes("seafarers") && gameState.settings.seafarersScenario === "wonders_of_catan" ? renderWonderPanel() : ""}
     <section class="side-panel awards-panel"><div class="panel-heading small-heading"><div><span class="panel-kicker">THE RACE</span><h2>On the board</h2></div><button class="text-button small" data-action="open-rules">RULES ↗</button></div><div class="race-list">${gameState.players.map((entry) => `<div class="race-row"><span class="race-color" style="--player-color:${entry.color}"></span><span class="race-name">${escapeHtml(entry.name)}</span><span class="race-pips">${countPips(visibleScore(entry,gameState))}<i>${"○".repeat(Math.max(0, Math.min(5, gameState.settings.target - visibleScore(entry,gameState))))}</i></span><strong>${visibleScore(entry,gameState)}</strong></div>`).join("")}</div><div class="award-pills"><span class="${gameState.awardHolders.road !== null ? "held" : ""}">↗ ROAD · ${gameState.players.find((p)=>p.id===gameState.awardHolders.road)?.name ?? "5+ needed"}</span>${barbarianAttack ? "" : `<span class="${gameState.awardHolders.army !== null ? "held" : ""}">✧ ARMY · ${gameState.players.find((p)=>p.id===gameState.awardHolders.army)?.name ?? "3+ needed"}</span>`}</div></section>
      <section class="side-panel chat-panel"><div class="panel-heading small-heading"><div><span class="panel-kicker">SAME TABLE</span><h2>${gameState.teams && chatTeamOnly && !spectatorMode ? "Team chat" : "Table chat"}</h2></div>${gameState.teams && !spectatorMode ? `<button class="chat-lock chat-mode" data-action="toggle-chat">${chatTeamOnly ? "TEAM" : "ALL"}</button>` : `<span class="chat-lock">${spectatorMode ? "READ ONLY" : "PRIVATE"}</span>`}</div><div class="chat-list">${chatMessages.slice(0, 5).map((message) => `<div class="chat-message"><b style="color:${cssColor(message.playerId)}">${escapeHtml(gameState.players[message.playerId]?.name ?? "Player")}</b><span>${escapeHtml(message.text)}</span></div>`).join("") || `<p class="empty-chat">No messages yet. Say hello.</p>`}</div>${spectatorMode ? "" : `<form class="chat-form" id="chat-form"><input name="message" maxlength="240" placeholder="${gameState.teams && chatTeamOnly ? "Only teammates can see this…" : "Say something kind…"}"/><button aria-label="Send message">↗</button></form>`}</section>
    </aside></div>
    ${gameState.gameOver ? `<div class="winner-banner"><div class="winner-mark">✦</div><div><span>TABLE COMPLETE</span><h2>${gameState.teams ? `Team ${gameState.gameOver.team + 1} wins!` : `${escapeHtml(gameState.players[gameState.gameOver.playerId]?.name ?? "Someone")} wins!`}</h2><small>${gameState.gameOver.points} points · ${gameState.settings.target} required</small></div><button class="button primary" data-action="new-room">Play again ↗</button></div>` : ""}
  </section>`;
  if (colorblind) document.body.classList.add("colorblind");
}

function renderModal() {
  if (!modal) return "";
  let body = ""; let title = ""; let kicker = "THE TABLE";
  if (modal.type === "fish") {
    title = "Spend your fish."; kicker = "FISHERMEN OF CATAN";
    const player = myPlayer(); const seafarers = gameState.extensions.includes("seafarers"); const citiesKnights = gameState.extensions.includes("cities_knights");
    const actions = [];
    if (gameState.board.robber !== null) actions.push(["remove_robber", 2, "Chase away the robber"]);
    if (seafarers && gameState.board.pirate !== null) actions.push(["remove_pirate", 2, "Chase away the pirate"]);
    if (gameState.players.some((entry) => entry.id !== localPlayerId && [...RESOURCES, ...(citiesKnights ? COMMODITIES : [])].some((type) => (entry.resources[type] ?? entry.commodities?.[type] ?? 0) > 0))) actions.push(["steal", 3, "Take a random card from a player"]);
    if (Object.values(gameState.bank).some((count)=>count>0)) actions.push(["resource", 4, "Take one resource from the bank"]);
    if (player.pieces.roads < 15) actions.push(["road", 5, "Build one free road"]);
    if (seafarers && player.pieces.ships < 15) actions.push(["ship", 5, "Build one free ship"]);
    if (citiesKnights ? Object.values(gameState.progressDecks ?? {}).some((deck) => deck.length) && player.progressCards.length < 4 : gameState.devDeck.length) actions.push(["development", 7, citiesKnights ? "Draw a progress card" : "Draw a development card"]);
    const tokenTotal = (player?.fishTokens ?? []).reduce((sum, value) => sum + value, 0);
    body = `<p class="modal-copy">Each action is paid separately. Choose tokens worth at least its cost; any extra value is lost. Fish never count as resources or toward a discard on 7.</p><form id="fish-form" class="modal-form fish-form"><label>Action<select name="fishAction">${actions.map(([id,cost,label],index)=>`<option value="${id}" ${index===0?"selected":""}>${cost} fish · ${label}</option>`).join("")}</select></label>${actions.some(([id])=>id==="steal")?`<label>Player<select name="targetId">${gameState.players.filter((entry)=>entry.id!==localPlayerId&&[...RESOURCES,...(citiesKnights?COMMODITIES:[])].some((type)=>(entry.resources[type]??entry.commodities?.[type]??0)>0)).map((entry)=>`<option value="${entry.id}">${escapeHtml(entry.name)}</option>`).join("")}</select></label>`:""}<label>Resource<select name="resource">${RESOURCES.map((resource)=>`<option value="${resource}" ${gameState.bank[resource]<1?"disabled":""}>${RESOURCE_GLYPHS[resource]} ${RESOURCE_LABELS[resource]} (${gameState.bank[resource]} in bank)</option>`).join("")}</select></label>${citiesKnights?`<label>Progress deck<select name="track">${["science","trade","politics"].map((track)=>`<option value="${track}" ${gameState.progressDecks[track]?.length?"":"disabled"}>${track}</option>`).join("")}</select></label>`:""}<fieldset class="fish-token-choices"><legend>Choose tokens (${tokenTotal} fish available)</legend>${(player?.fishTokens??[]).map((value,index)=>`<label><input type="checkbox" name="fishTokenIndexes" value="${index}"/><span>🐟 ${value}</span></label>`).join("")}</fieldset><p class="modal-footnote">Three fish can take a random resource; with Cities & Knights this may also be a commodity. In a combined game, seven fish draws from the selected card deck.</p><button class="button primary" type="submit">Pay fish →</button></form>`;
  } else if (modal.type === "fish-replace") {
    title = "Replace a fish token."; kicker = "FISHERMEN OF CATAN";
    body = `<p class="modal-copy">You have seven fish tokens and an overflow draw. Discard one token, then draw a random replacement. The choice waits until your turn.</p><form id="fish-replace-form" class="modal-form"><label>Discard<select name="fishTokenIndex">${(myPlayer()?.fishTokens ?? []).map((value,index)=>`<option value="${index}">Fish token · ${value}</option>`).join("")}</select></label><button class="button primary" type="submit">Draw replacement →</button></form>`;
  } else if (modal.type === "old-boot") {
    title = "Pass the Old Boot."; kicker = "FISHERMEN OF CATAN";
    const current = visibleScore(myPlayer(), gameState);
    const recipients = gameState.players.filter((entry) => entry.id !== localPlayerId && visibleScore(entry, gameState) >= current);
    const soleLeader = gameState.players.filter((entry) => visibleScore(entry, gameState) >= current).length === 1;
    body = `<p class="modal-copy">The Old Boot adds one point to your winning target. During your turn, pass it only to a player with at least ${current} visible points. Hidden Victory Point cards do not count. The sole visible leader must keep it.</p>${soleLeader ? `<p class="modal-copy">You are the sole visible leader, so you must keep the boot.</p>` : recipients.length ? `<form id="old-boot-form" class="modal-form"><label>Give the boot to<select name="targetId">${recipients.map((entry)=>`<option value="${entry.id}">${escapeHtml(entry.name)} · ${visibleScore(entry,gameState)} VP</option>`).join("")}</select></label><button class="button primary" type="submit">Pass the boot →</button></form>` : `<p class="modal-copy">No other player has as many visible points yet.</p>`}`;
  } else if (modal.type === "trade") {
    title = "Make a deal."; kicker = "PLAYER TRADE";
    const tradeTypes = [...RESOURCES, ...(gameState.expansions.traders_barbarians?.scenario === "rivers" || gameState.expansions.traders_barbarians?.scenario === "barbarian_attack" || gameState.extensions.includes("explorers_pirates") ? ["coins"] : [])];
    const tradeLabel = (type, own = false) => type === "coins" ? `◉ Gold coins${own ? ` (${myPlayer()?.coins ?? 0})` : ""}` : `${RESOURCE_GLYPHS[type] ?? "◉"} ${RESOURCE_LABELS[type] ?? type}${own ? ` (${myPlayer()?.resources[type] ?? myPlayer()?.commodities[type] ?? 0})` : ""}`;
    body = `<form id="trade-form" class="modal-form"><label>Offer<select name="give">${tradeTypes.map((type) => `<option value="${type}">${tradeLabel(type, true)}</option>`).join("")}</select><input type="number" name="giveCount" min="0" value="1"/></label><label>To player<select name="targetId"><option value="anyone">Anyone at the table · first to accept</option>${gameState.players.filter((player) => player.id !== localPlayerId).map((player) => `<option value="${player.id}">${escapeHtml(player.name)}</option>`).join("")}</select></label><label>For<select name="get">${tradeTypes.map((type) => `<option value="${type}">${tradeLabel(type)}</option>`).join("")}</select><input type="number" name="getCount" min="0" value="1"/></label><p class="modal-footnote">Set one amount to 0 to offer a gift or ask for one. Both sides cannot be 0.</p><button class="button primary" type="submit">Offer trade →</button></form><div class="incoming-trades">${gameState.offers.filter((offer) => (offer.to === localPlayerId || offer.to === "anyone") && offer.from !== localPlayerId).map((offer) => `<div class="trade-offer"><span><b>${escapeHtml(gameState.players[offer.from].name)}</b> offers ${offer.giveCount} ${offer.give} for ${offer.getCount} ${offer.get}</span><span><button data-action="accept-trade" data-offer="${offer.id}">Accept</button><button data-action="decline-trade" data-offer="${offer.id}">Decline</button></span></div>`).join("")}</div>`;
  } else if (modal.type === "bank") {
    title = "Find your ratio."; kicker = "BANK & PORTS";
    const explorersPirates = gameState.extensions.includes("explorers_pirates");
    const barbarianAttack = gameState.expansions.traders_barbarians?.scenario === "barbarian_attack";
    const bankReceives = [...RESOURCES, ...(gameState.expansions.traders_barbarians?.scenario === "rivers" || explorersPirates || barbarianAttack ? ["coins"] : [])];
    const bankGive = explorersPirates || barbarianAttack ? [...RESOURCES, "coins"] : RESOURCES;
    body = `<p class="modal-copy">${explorersPirates ? "Trade 3 matching resources for a different resource or 1 gold; spend 2 gold for a resource, up to twice per turn." : barbarianAttack ? "Trade resources for gold at 4:1, 3:1 with a general port, or 2:1 with a matching port. Spend 2 gold for a resource up to twice this turn." : "Trade with the bank at your table ratio, or improve your offer with a port where you have a settlement or city. In Rivers, you may also trade resources for gold at the same ratio."}</p><form id="bank-form" class="modal-form bank-form"><label>Give<select name="give">${bankGive.map((resource) => `<option value="${resource}">${resource === "coins" ? "◉ Gold coins" : `${RESOURCE_GLYPHS[resource]} ${RESOURCE_LABELS[resource]}`}</option>`).join("")}</select></label><label>Cards<select name="amount">${[4,3,2].map((n) => `<option value="${n}">${n} cards</option>`).join("")}</select></label><span class="swap-arrow">→</span><label>Receive<select name="get">${bankReceives.map((resource) => `<option value="${resource}">${resource === "coins" ? "◉ Gold coin" : `${RESOURCE_GLYPHS[resource]} ${RESOURCE_LABELS[resource]}`}</option>`).join("")}</select></label><button class="button primary" type="submit">Make the trade</button></form><p class="modal-footnote">${explorersPirates || barbarianAttack ? "Gold can also be traded with other players. It is not a resource card." : "Port access is counted from settlements and cities at a port edge."}</p>`;
  } else if (modal.type === "gold-trade") {
    title = "Spend your gold."; kicker = gameState.extensions.includes("explorers_pirates") ? "EXPLORERS & PIRATES" : "RIVERS OF CATAN";
    body = `<p class="modal-copy">Spend 2 gold coins for one basic resource, up to twice during your action phase. ${myPlayer()?.coins ?? 0} coins available · ${Math.max(0, 2 - (myPlayer()?.coinsUsedThisTurn ?? 0))} exchanges left this action phase.</p><form id="gold-trade-form" class="modal-form"><label>Take from the supply<select name="resource">${RESOURCES.map((resource) => `<option value="${resource}" ${gameState.bank[resource] < 1 ? "disabled" : ""}>${RESOURCE_GLYPHS[resource]} ${RESOURCE_LABELS[resource]} (${gameState.bank[resource]} available)</option>`).join("")}</select></label><button class="button primary" type="submit" ${myPlayer()?.coins < 2 || (myPlayer()?.coinsUsedThisTurn ?? 0) >= 2 ? "disabled" : ""}>Spend 2 coins →</button></form>`;
  } else if (modal.type === "discard") {
    const required = gameState.pendingDiscards.find((entry) => entry.playerId === localPlayerId)?.count ?? 0;
    title = `Set aside ${required} cards.`; kicker = "THE ROBBER ROLLED A 7";
    body = `<form id="discard-form" class="modal-form discard-form"><p class="modal-copy">Choose exactly ${required} cards to discard. Your current hand is shown below.</p>${RESOURCES.map((resource) => `<label class="discard-row"><span>${RESOURCE_GLYPHS[resource]} ${RESOURCE_LABELS[resource]} · ${myPlayer()?.resources[resource] ?? 0}</span><input type="number" min="0" max="${myPlayer()?.resources[resource] ?? 0}" name="${resource}" value="0"/></label>`).join("")}<button class="button primary" type="submit">Discard cards →</button></form>`;
  } else if (modal.type === "steal") {
    const barbarianSeven = gameState.robberMovement === "barbarian_seven";
    title = barbarianSeven ? "Choose someone to lose a card." : "Choose someone to rob."; kicker = barbarianSeven ? "A SEVEN WAS ROLLED" : "THE ROBBER MOVED";
    const victims = gameState.pendingRobberVictims.map((id) => gameState.players.find((entry) => entry.id === id)).filter(Boolean);
    body = `<p class="modal-copy">${barbarianSeven ? "Choose any player with resource cards. They lose one random resource card; coins cannot be stolen." : "Choose one adjacent player. You’ll take one random resource card from their hand."}</p><div class="resource-choice">${victims.map((victim) => `<button data-action="steal-from" data-player="${victim.id}"><span class="score-dot" style="--player-color:${victim.color}"></span>${escapeHtml(victim.name)}</button>`).join("")}</div>`;
  } else if (modal.type === "wagon-vote") {
    const vote = gameState.expansions.traders_barbarians.merchantTrains.pendingVote;
    const edges = vote?.legalEdges ?? legalWagonPlacements(gameState);
    title = "Where should the wagon go?"; kicker = "MERCHANT TRAINS · VOTING ROUND";
    body = `<p class="modal-copy">Choose an open road edge. You may bid wool and/or grain; bids return to the supply after voting. A winning location or player determines where the wagon is placed.</p><form id="wagon-vote-form" class="modal-form"><label>Place wagon on<select name="edgeId">${edges.map((edgeId) => `<option value="${edgeId}">Open edge ${edgeId + 1}${gameState.players.some((entry) => entry.roads.includes(edgeId)) ? " · road" : ""}</option>`).join("")}</select></label><label>Wool bid<input name="wool" type="number" min="0" max="${myPlayer()?.resources.sheep ?? 0}" value="0"/></label><label>Grain bid<input name="wheat" type="number" min="0" max="${myPlayer()?.resources.wheat ?? 0}" value="0"/></label><button class="button primary" type="submit">Cast vote →</button></form>`;
  } else if (modal.type === "barbarian-card") {
    const card = gameState.pendingBarbarianCard;
    title = `${card?.type?.replaceAll("_", " ") ?? "Development card"}.`; kicker = "BARBARIAN ATTACK · PLAY NOW";
    const coastal = gameState.board.coastalOrder.map((id) => gameState.board.tiles[id]);
    const option = (tile) => `<option value="${tile.id}">Hex ${tile.id + 1} · ${tile.number ?? "no number"} · ${tile.barbarianCount} barbarian${tile.barbarianCount === 1 ? "" : "s"}</option>`;
    const noKnights = ["knighthood", "swift_knight"].includes(card?.type) && (myPlayer()?.pieces.knights ?? 0) <= 0;
    const treasonTargets = coastal.filter((tile) => !tile.conquered && tile.barbarianCount < 3);
    const canResolveTreason = treasonTargets.some((first, index) => treasonTargets.slice(index + 1).some((second) => {
      const sourceCount = coastal.filter((tile) => tile.id !== first.id && tile.id !== second.id && tile.barbarianCount > 0).length;
      return sourceCount >= 2 || (gameState.expansions.traders_barbarians.barbarianSupply ?? 0) > 0;
    }));
    const noTreasonTargets = card?.type === "treason" && !canResolveTreason;
    let fields = "";
    if (card?.type === "capture") fields = `<label>Coastal hex<select name="tileId">${coastal.filter((tile) => tile.barbarianCount > 0).map(option).join("")}</select></label>`;
    else if (noKnights || noTreasonTargets) fields = `<input type="hidden" name="skip" value="true"/>`;
    else if (card?.type === "knighthood") fields = `<label>Castle edge<select name="edgeId">${gameState.board.tiles[gameState.board.castleHexId].edges.filter((edgeId) => !gameState.players.some((entry) => entry.barbarianKnights.some((knight) => knight.edge === edgeId))).map((edgeId) => `<option value="${edgeId}">Castle edge ${edgeId + 1}</option>`).join("")}</select></label>`;
    else if (card?.type === "swift_knight") fields = `<label>Open edge<select name="edgeId">${gameState.board.edges.filter((edge) => !gameState.players.some((entry) => entry.barbarianKnights.some((knight) => knight.edge === edge.id))).map((edge) => `<option value="${edge.id}">Edge ${edge.id + 1}</option>`).join("")}</select></label>`;
    else if (card?.type === "treason") fields = `<label>Source hex 1<select name="sourceTile1">${coastal.map(option).join("")}</select></label><label>Destination hex 1<select name="destinationTile1">${coastal.filter((tile) => !tile.conquered).map(option).join("")}</select></label><label>Source hex 2<select name="sourceTile2">${coastal.map(option).join("")}</select></label><label>Destination hex 2<select name="destinationTile2">${coastal.filter((tile) => !tile.conquered).map(option).join("")}</select></label>`;
    const noEffect = noKnights || noTreasonTargets;
    const instructions = noKnights ? "You have no knights left in your supply. Discard this card without effect so the game can continue." : noTreasonTargets ? "There are not enough legal source or destination hexes for Treason. Discard this card without effect so the game can continue." : { capture: "Remove one coastal barbarian and add it to your prisoners. Every two prisoners are worth one point.", knighthood: "Place one of your knights on an empty edge of the castle hex.", swift_knight: "Place one of your knights on any empty edge.", treason: "Take 2 gold and move two barbarians from separate coastal hexes to two different, unconquered coastal hexes." }[card?.type] ?? "Resolve this card now.";
    body = `<p class="modal-copy">${escapeHtml(instructions)}</p><form id="barbarian-card-form" class="modal-form">${fields}<button class="button primary" type="submit">${noEffect ? "Discard unusable card →" : "Play card →"}</button></form>`;
  } else if (modal.type === "gold-choice") {
    const pending = gameState.pendingGoldChoices[0];
    title = pending?.kind === "aqueduct" ? "Aqueduct resource." : "Choose your gold."; kicker = pending?.kind === "aqueduct" ? "SCIENCE IMPROVEMENT" : "GOLD FIELDS";
    const requested = pending?.count ?? 1;
    const count = goldChoiceAvailableCount(gameState, pending);
    const shortage = count < requested;
    const instruction = pending?.kind === "aqueduct"
      ? "Science level 3 lets you take one resource when you received no cards during production."
      : `Choose ${requested} resource card${requested === 1 ? "" : "s"} from the bank. You may choose the same resource twice if it has cards left.`;
    body = `<p class="modal-copy">${instruction}${shortage ? ` The bank has only ${count} card${count === 1 ? "" : "s"} available, so take what remains.` : ""}</p><div class="resource-choice">${RESOURCES.map((resource) => `<button data-action="pick-gold" data-resource="${resource}" ${gameState.bank[resource] < 1 || modal.picks.length >= count ? "disabled" : ""}>${RESOURCE_GLYPHS[resource]} ${RESOURCE_LABELS[resource]} <small>${modal.picks.filter((picked) => picked === resource).length}</small></button>`).join("")}</div><div class="plenty-actions"><span>${modal.picks.length}/${count} available</span><button class="button primary" data-action="confirm-gold" ${modal.picks.length === count ? "" : "disabled"}>${count ? "Take cards →" : "Continue →"}</button></div>`;
  } else if (modal.type === "cards") {
    title = "A little something up your sleeve."; kicker = "DEVELOPMENT CARDS";
    const cards = myPlayer()?.development ?? [];
    body = cards.length ? `<div class="card-list">${cards.map((card, index) => `<div class="dev-card"><span>✧</span><div><strong>${card.type === "victory_point" ? "Victory point" : escapeHtml(card.type.replaceAll("_", " "))}</strong><small>${card.type === "victory_point" ? "Counted toward your score" : card.boughtTurn === gameState.turn ? "Available next turn" : "Ready to play"}</small></div>${card.type === "victory_point" || card.boughtTurn === gameState.turn || gameState.usedDevelopment || !["main", "paired_action"].includes(gameState.phase) ? "" : `<button data-action="play-card" data-card="${card.type}">Play →</button>`}</div>`).join("")}</div>` : `<p class="modal-copy">No cards in hand yet. Buy a development card with wool, grain, and ore.</p>`;
  } else if (modal.type === "progress") {
    title = "Your progress cards."; kicker = "CITIES & KNIGHTS";
    const player = myPlayer(); const cards = player?.progressCards ?? [];
    const ready = gameState.phase === "main" && (gameState.dice !== null || gameState.dice === null);
    body = `<p class="modal-copy">Play any number during your action phase. Alchemy is the only card you can play before rolling. Victory points are shown in your score and counted automatically.</p>${player?.scenarioVP ? `<p class="progress-vp">${player.scenarioVP} progress point${player.scenarioVP === 1 ? "" : "s"} already earned</p>` : ""}<div class="card-list">${cards.map((card) => {
      const beforeRollOnly = card.name === "alchemy";
      const canPlay = ready && (beforeRollOnly ? gameState.dice === null : gameState.dice !== null);
      return `<div class="dev-card progress-card"><span>✧</span><div><strong>${escapeHtml(PROGRESS_CARD_LABELS[card.name] ?? card.name.replaceAll("_", " "))}</strong><small>${escapeHtml(card.track)} · ${canPlay ? "Ready to play" : beforeRollOnly ? "Play before the dice roll" : "Available after rolling"}</small></div>${canPlay ? `<button data-action="select-progress-card" data-card="${card.name}">Play →</button>` : ""}</div>`;
    }).join("") || `<p class="modal-copy">No progress cards in hand. City improvements may earn cards when the event die matches.</p>`}</div>`;
  } else if (modal.type === "progress-action") {
    const card = modal.card; const label = PROGRESS_CARD_LABELS[card] ?? card.replaceAll("_", " ");
    title = `Play ${label}.`; kicker = "CITIES & KNIGHTS · PROGRESS CARD";
    body = progressCardActionForm(card);
  } else if (modal.type === "progress-discard") {
    title = "Return a progress card."; kicker = "FOUR CARD HAND LIMIT";
    body = `<p class="modal-copy">${gameState.pendingRollResolution ? "You drew a progress card while it was another player's turn. Return one card to the bottom of its matching deck to continue the roll." : "Choose a card to return to the bottom of its matching deck before ending your turn."}</p><div class="card-list">${(myPlayer()?.progressCards ?? []).map((card) => `<div class="dev-card progress-card"><span>✧</span><div><strong>${escapeHtml(PROGRESS_CARD_LABELS[card.name] ?? card.name.replaceAll("_", " "))}</strong><small>${escapeHtml(card.track)}</small></div><button data-action="discard-progress" data-card="${card.name}">Return →</button></div>`).join("")}</div>`;
  } else if (modal.type === "defense-progress") {
    title = "Choose a progress card."; kicker = "BARBARIAN DEFENSE REWARD";
    const available = ["science", "trade", "politics"].filter((track) => gameState.progressDecks[track]?.length);
    body = `<p class="modal-copy">Your active knights tied for the strongest defense. Choose one progress deck to draw from.</p><div class="resource-choice">${available.map((track) => `<button data-action="choose-defense-progress" data-track="${track}">${escapeHtml(track)}<small>${gameState.progressDecks[track].length} cards</small></button>`).join("")}</div>`;
  } else if (modal.type === "card-pick") {
    title = modal.card === "monopoly" ? "Call a monopoly." : "Choose your resources."; kicker = "PLAY A DEVELOPMENT CARD";
    body = modal.card === "monopoly" ? `<p class="modal-copy">Choose a resource. Each other player gives you every card of that kind.</p><div class="resource-choice">${RESOURCES.map((r) => `<button data-action="confirm-card" data-resource="${r}">${RESOURCE_GLYPHS[r]} ${RESOURCE_LABELS[r]}</button>`).join("")}</div>` : `<p class="modal-copy">Choose two cards to collect from the bank.</p><div class="resource-choice">${RESOURCES.map((r) => `<button data-action="pick-plenty" data-resource="${r}">${RESOURCE_GLYPHS[r]} ${RESOURCE_LABELS[r]} <small>${modal.picks.filter((p)=>p===r).length}</small></button>`).join("")}</div><div class="plenty-actions"><span>${modal.picks.length}/2 selected</span><button class="button primary" data-action="confirm-plenty" ${modal.picks.length === 2 ? "" : "disabled"}>Collect →</button></div>`;
  } else if (modal.type === "help") {
    title = "A quick guide to the island."; kicker = "RULEBOOK · CORE GAME";
    const citiesKnights = (gameState?.extensions ?? [...selectedExtensions]).includes("cities_knights");
    const list = [
      ["Setup", citiesKnights
        ? "Round one: each player places a settlement and road. In reverse order, round two gives each player a city and road instead of a second settlement. Take one resource for each productive hex adjacent to that starting city."
        : "Players place two settlements and two connecting roads. The second settlement gives one starting resource for every adjacent productive hex."],
      ["The roll", citiesKnights
        ? "Roll the two production dice and the event die. Resolve the event first. Settlements collect one resource; cities collect the resource and commodity shown for each producing terrain. A 7 skips production and makes large hands discard half. The robber becomes active after the first barbarian attack."
        : "On your turn, roll two dice. Every settlement touching a matching number receives one resource; a city receives two. A 7 makes large hands discard half, then moves the robber."],
      ["Resource shortages", "If the bank cannot supply everyone who is due a resource, no one receives that resource this roll. If only one player is due that resource, they take as many of the remaining cards as the bank has."],
      ["Build", "Roads need lumber and brick. Settlements need one of each basic resource and must stay two intersections apart. Cities upgrade your settlements."],
      ["Ports", "A settlement or city at the end of a port edge gives a better bank trade ratio. Resource ports trade that resource at 2:1; general ports at 3:1."],
      ["Awards & cards", "The longest connected road (5+) and largest army (3+ Knight cards played) are each worth two points. You may play one non-Victory-Point development card per turn, either before rolling or during your action phase, but not the turn you bought it. Development cards include Knights, progress actions, and hidden victory points."],
      ["Robber", citiesKnights
        ? "After the robber has entered play following the first barbarian attack, a 7 and any required discards let the active player move it and take one random resource or commodity card from one adjacent opponent. Before the first attack, the robber is inactive."
        : "After a 7 and the required discards, move the robber, choose one adjacent opponent with a building, then take one random resource card from their hand. If no adjacent opponent has cards, no one is robbed."],
      ["Win", `Reach ${gameState?.settings.target ?? 10} victory points on your turn to win. In team mode, players share a victory.`],
      ["Friendly robber", "When enabled, the robber cannot be moved next to a settlement owned by a player with 2 or fewer visible points. If no legal hex remains, the robber moves to the desert; only a player with more than 2 visible points can be robbed."],
      ["Balanced dice", "Draw from a 36-roll deck containing the normal two-dice probabilities, then reshuffle after the deck runs out."],
      ["No early sevens", "This house rule prevents a 7 during the first two full rounds."],
      ["Discard limit", `When a 7 is rolled, a player with more than ${gameState?.settings.discardLimit ?? 7} resource cards discards half, rounded down.`],
      ["Turn timer", `Choose a timed turn or infinite time in the lobby. A timed turn ends automatically after ${gameState?.settings.turnTimer ? `${gameState.settings.turnTimer} seconds` : "no limit"}.`],
      ["Flexible trades", "This table allows a zero amount on either side so players can give cards freely or ask for a gift. This is a house rule; the standard CATAN rule requires trades to exchange resources."],
      ["5–6 players", "The current official 5–6 player rule uses paired turns: the first player rolls and takes a full turn, then the paired player takes an action phase. The paired player can build and trade with the bank, but cannot trade with other players. This replaces the older special build phase."],
      ["7–8 players", "This table uses a house rule for 7–8 seats: after a full turn, each seat gets one build action or may pass. The official CATAN 5–6 extension does not cover 7–8 players."],
      ["Teams", "Seats alternate between teams. Teammates share the victory point target; 2v2, 3v3, and 4v4 tables use 4, 6, or 8 seats."],
      ["Hidden tiles", "Each player reveals nearby face-down terrain from their own settlements. This is a house rule and can be used with a base map."],
    ];
    const selectedModes = gameState?.extensions ?? [...selectedExtensions];
    const expansionEntries = RULEBOOK_SECTIONS.filter((section) => !gameState && selectedModes.length <= 1 || selectedModes.includes(section.mode))
      .flatMap((section) => section.rules.map(([heading, text]) => [`${section.title} · ${heading}`, text]));
    const searchableRules = [...list, ...expansionEntries];
    const officialLinks = `<div class="rule-links">${OFFICIAL_RULE_LINKS.map(([title, url]) => `<a href="${url}" target="_blank" rel="noopener">${title} official rules ↗</a>`).join("")}<a href="https://www.catan.com/faq/cities-knights" target="_blank" rel="noopener">Cities & Knights FAQ ↗</a><a href="https://www.catan.com/faq/catan" target="_blank" rel="noopener">Core rules FAQ ↗</a></div>`;
    body = `<label class="rule-search"><span>⌕</span><input id="rule-search" value="${escapeHtml(searchRules)}" placeholder="Search a rule…"/></label><div class="rulebook-list">${searchableRules.filter(([heading, text]) => `${heading} ${text}`.toLowerCase().includes(searchRules.toLowerCase())).map(([heading,text]) => `<details open><summary>${escapeHtml(heading)}<span>+</span></summary><p>${escapeHtml(text)}</p></details>`).join("") || `<p class="modal-copy">No matching rule. Try another word.</p>`}</div>${officialLinks}<div class="module-footnote">This searchable guide is written in our own words and now includes the named scenarios for every expansion. The official rulebooks contain complete component lists, diagrams, and scenario setup; some expansion mechanics described here are not yet enforced by the game engine.</div>`;
  } else if (modal.type === "tutorial") {
    title = "A three-minute start."; kicker = "QUICK TUTORIAL";
    const citiesKnights = (gameState?.extensions ?? [...selectedExtensions]).includes("cities_knights");
    const setupStep = citiesKnights
      ? "Round one: place a settlement and road. In reverse order, place a city and road in round two; your city gives one starting resource for each adjacent productive hex."
      : "At setup, pick two good intersections and place a road beside each settlement. Your second settlement gives one starting resource for each adjacent productive hex.";
    const steps = [["1 / Find your foothold", setupStep], ["2 / Roll for resources", "Roll at the start of your turn. Settlements collect one matching resource; cities collect two. Seven moves the robber after any required discards."], ["3 / Grow your network", "Build connected roads and settlements, upgrade to cities, and trade spare cards with players or the bank. Ports can improve your bank ratio."], ["4 / Reach the goal", "Collect points from settlements, cities, awards, and hidden victory point cards. Be the first to reach the target score on your turn."]];
    const step = Math.max(0, Math.min(steps.length - 1, modal.step ?? 0));
    body = `<div class="tutorial-step"><span class="tutorial-number">${steps[step][0]}</span><p>${steps[step][1]}</p></div><div class="tutorial-controls"><button class="button quiet" data-action="tutorial-prev" ${step===0?"disabled":""}>← Previous</button><span>${step+1} / ${steps.length}</span><button class="button primary" data-action="tutorial-next">${step===steps.length-1?"Done":"Next →"}</button></div>`;
  } else if (modal.type === "why") {
    title = "Let’s find the reason."; kicker = "BUILDING HELP";
    const player = myPlayer();
    const setupCity = gameState?.phase === "setup_settlement" && (gameState.extensions.includes("cities_knights") || gameState.expansions.traders_barbarians?.scenario === "barbarian_attack") && gameState.setupIndex >= gameState.players.length;
    let reason = !gameState ? "Open a table to see why an action is unavailable." : gameState.gameOver ? "The game is over." : !myTurn() ? "It’s another player’s turn. You can build when the turn comes back around." : gameState.phase === "discard" ? "Finish your required discard first." : gameState.phase === "move_robber" ? "Move the robber before building." : gameState.phase === "setup_settlement" ? `Choose a highlighted intersection for your setup ${gameState.extensions.includes("explorers_pirates") ? gameState.setupIndex < gameState.players.length ? "harbor settlement" : "regular settlement" : setupCity ? "city" : "settlement"}.` : gameState.phase === "setup_road" ? "Choose a highlighted road edge beside your regular settlement." : gameState.phase === "setup_ship" ? "Choose a highlighted sea route beside your harbor settlement." : gameState.phase === "main" && gameState.dice === null ? "Roll first. Building and trading unlock after the dice roll." : "Choose a build action, then click a highlighted road edge or intersection.";
    if (player && ["main", "between_build"].includes(gameState.phase) && myTurn() && (gameState.dice !== null || gameState.phase === "between_build")) {
      if (buildMode === "road") reason = player.pieces.roads >= 15 ? "You have used all fifteen road pieces." : !canPay(player, "road") && gameState.freeRoads <= 0 ? "Roads cost one lumber and one brick." : legalRoads(gameState, localPlayerId).length === 0 ? "No open road edge connects to your network." : "Choose one of the highlighted road edges that touches your road or settlement network.";
      else if (buildMode === "settlement") reason = player.pieces.settlements >= 5 ? "You have used all five settlement pieces." : !canPay(player, "settlement") ? "Settlements cost one each of lumber, brick, wool, and grain." : legalVertices(gameState, localPlayerId).length === 0 ? "No legal intersection is open beside your road network. Settlements need one empty intersection between each other." : "Choose a highlighted intersection beside one of your roads, with no neighboring settlement or city.";
      else if (buildMode === "city") reason = !player.structures.some((building) => building.kind === "settlement") ? "A city upgrades one of your settlements." : player.pieces.cities >= 4 ? "You have used all four city pieces." : !canPay(player, "city") ? "Cities cost two grain and three ore." : "Click one of your highlighted settlements to upgrade it.";
      else if (gameState.phase === "between_build") reason = gameState.betweenBuildMode === "single" ? "Choose one build action and a highlighted spot, or pass." : "Choose a build action and spend any resources before the next player starts their turn.";
    }
    body = `<p class="modal-copy">${reason}</p><button class="button secondary" data-action="open-rules">Read the core rules →</button>`;
  } else if (modal.type === "bots") {
    title = "Let the bots play."; kicker = "BOT BALANCE LAB";
    const result = modal.results;
    body = `${modal.progress ? `<div class="sim-progress"><span>GAME ${modal.progress.completed} / ${modal.progress.total}</span><div><i style="width:${Math.round(modal.progress.completed / modal.progress.total * 100)}%"></i></div></div>` : ""}${result ? `<div class="sim-results"><div class="sim-wins">${result.wins.map((entry)=>`<div><span class="seat-color" style="--seat-color:var(--player-${entry.id})">${entry.id+1}</span><strong>${escapeHtml(entry.name)}</strong><span>${entry.wins} win${entry.wins===1?"":"s"}</span></div>`).join("")}</div><div class="sim-games">${result.games.map((game,index)=>`<p><b>Game ${index+1}</b><span>${escapeHtml(game.winner)} · ${game.points} VP · ${game.rounds} rounds · ${game.playerTradeOffers} offers · ${game.playerTrades} accepted · ${game.bankTrades} bank trades${game.stoppedBecause ? ` · ${escapeHtml(game.stoppedBecause)}` : ""}</span></p>`).join("")}</div>${result.capped?`<small>${result.capped} game(s) did not finish before the action limit.</small>`:""}</div>` : `<form id="bot-sim-form" class="modal-form"><label>Players<select name="players">${[2,3,4,5,6,7,8].map((n)=>`<option value="${n}" ${n===4?"selected":""}>${n} bots</option>`).join("")}</select></label><label>Games<select name="games">${[1,3,5].map((n)=>`<option value="${n}" ${n===3?"selected":""}>${n} game${n===1?"":"s"}</option>`).join("")}</select></label><label>Difficulty<select name="difficulty">${["easy","normal","hard"].map((level)=>`<option ${level==="normal"?"selected":""}>${level}</option>`).join("")}</select></label><button class="button primary" type="submit" ${modal.running?"disabled":""}>${modal.running?"Simulation running…":"Run simulation →"}</button></form>`}${modal.error ? `<p class="sim-error" role="alert">Simulation could not run: ${escapeHtml(modal.error)}</p>` : ""}<p class="modal-footnote">Bots use player trades and road-building goals on a freshly shuffled board. The report shows when a game reaches its action limit or stalls.</p>`;
  } else if (modal.type === "replay") {
    const action = replayIndex > 0 ? replayActions[replayIndex - 1] : null;
    const actor = action ? gameState.players.find((player) => player.id === action.playerId)?.name ?? "Table" : "Starting position";
    title = "Replay this table."; kicker = "GAME REPLAY · READ ONLY";
    body = `<p class="modal-copy">Step through the recorded actions. Random rolls and card draws replay from the same saved game seed.</p><div class="replay-position"><span>${replayIndex} / ${replayActions.length} actions</span><strong>${escapeHtml(actor)} · ${escapeHtml(action?.type?.replaceAll("_", " ") ?? "Start")}</strong></div><div class="replay-controls"><button class="button secondary" data-action="replay-start" ${replayIndex === 0 ? "disabled" : ""}>⟲ Start</button><button class="button quiet" data-action="replay-prev" ${replayIndex === 0 ? "disabled" : ""}>← Previous</button><button class="button primary" data-action="replay-next" ${replayIndex >= replayActions.length ? "disabled" : ""}>Next →</button><button class="button quiet" data-action="replay-end" ${replayIndex >= replayActions.length ? "disabled" : ""}>End ⟲</button></div><button class="button quiet replay-close" data-action="close-replay">Return to live table</button>`;
  }
  return `<div class="modal-backdrop" data-action="close-modal"><section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title"><button class="modal-close" data-action="close-modal" aria-label="Close">×</button><span class="panel-kicker">${kicker}</span><h2 id="modal-title">${title}</h2>${body}</section></div>`;
}

function renderEditor() {
  setStatus("Map workshop · shape your island");
  const tile = editorMap.tiles[editorSelection] ?? editorMap.tiles[0];
  const board = createBoard({ customMap: editorMap });
  const balance = checkMapBalance(board);
  const ports = editorMap.ports ?? [];
  app.innerHTML = `<section class="editor-page"><div class="page-heading"><div><div class="eyebrow">MAP WORKSHOP</div><h1>Draw an island.</h1><p>Every map gets its own little character. Change the terrain and numbers, check the balance, and pass it around.</p></div><div class="tool-actions"><button class="button quiet" data-action="back-home">← Back to table</button></div></div>
    <div class="editor-layout"><section class="editor-board-panel"><div class="board-panel-top"><div><span class="panel-kicker">CUSTOM LAYOUT</span><h2>${escapeHtml(editorMap.name ?? "Untitled island")}</h2></div><div class="balance-score"><strong>${balance.score}</strong><small>MAP SCORE</small></div></div><div class="map-shape-controls"><label class="setting"><span>Shape</span><select id="map-shape"><option value="hex" ${(editorMap.shape ?? "hex") === "hex" ? "selected" : ""}>Hex island</option><option value="diamond" ${editorMap.shape === "diamond" ? "selected" : ""}>Diamond</option><option value="square" ${editorMap.shape === "square" ? "selected" : ""}>Grid</option><option value="ring" ${editorMap.shape === "ring" ? "selected" : ""}>Ring</option><option value="archipelago" ${editorMap.shape === "archipelago" ? "selected" : ""}>Archipelago</option></select></label><label class="setting"><span>Map size</span><select id="map-size">${[1,2,3,4,5].map((size) => `<option value="${size}" ${(editorMap.size ?? 2) === size ? "selected" : ""}>${size === 1 ? "Small" : size === 2 ? "Standard" : size === 3 ? "Large" : size === 4 ? "Extra large" : "Huge"}</option>`).join("")}</select></label><button class="button secondary" data-action="reshape-map">Apply layout</button><button class="button quiet" data-action="add-map-hex">+ Add neighboring hex</button><button class="button quiet" data-action="remove-map-hex" ${editorMap.tiles.length <= 7 ? "disabled" : ""}>− Remove selected hex</button></div><div class="editor-board board-wrap">${boardGeometry(board, { isEditor: true })}</div><div class="editor-legend"><span>◉ Select a hex to edit</span><span>${editorMap.tiles.length} terrain hexes · ${ports.length} ports</span></div></section>
      <aside class="side-column editor-controls"><section class="side-panel"><div class="panel-heading small-heading"><div><span class="panel-kicker">SELECTED HEX</span><h2>Hex ${String(editorSelection + 1).padStart(2,"0")}</h2></div></div><label class="setting editor-field"><span>Terrain</span><select id="edit-terrain">${TERRAIN.map((terrain) => `<option value="${terrain}" ${terrain === tile.terrain ? "selected" : ""}>${TERRAIN_LABELS[terrain]}</option>`).join("")}</select></label><label class="setting editor-field"><span>Number token</span><select id="edit-number">${["none",2,3,4,5,6,8,9,10,11,12].map((number) => `<option value="${number}" ${String(tile.number ?? "none") === String(number) ? "selected" : ""}>${number === "none" ? "No number" : number}</option>`).join("")}</select></label><label class="setting editor-field"><span>Map name</span><input id="map-name" maxlength="36" value="${escapeHtml(editorMap.name ?? "My island")}"/></label><div class="field-help">Desert and sea hexes have no number; the desert starts with the robber.</div></section>
        <section class="side-panel"><div class="panel-heading small-heading"><div><span class="panel-kicker">PORTS</span><h2>Harbor edges</h2></div></div><div class="port-editor">${ports.map((port,index) => `<label><span>Port ${index+1}</span><select data-port="${index}"><option value="3:any" ${!port.resource ? "selected" : ""}>3:1 General</option>${RESOURCES.map((resource)=>`<option value="2:${resource}" ${port.resource===resource?"selected":""}>2:1 ${RESOURCE_LABELS[resource]}</option>`).join("")}</select></label>`).join("")}</div></section>
        <section class="side-panel balance-panel"><div class="panel-heading small-heading"><div><span class="panel-kicker">BALANCE CHECK</span><h2>${balance.score >= 75 ? "Looks steady." : "A few things to tune."}</h2></div><span class="score-mark">${balance.score}</span></div><div class="balance-notes">${balance.notes.map((note) => `<p>${escapeHtml(note)}</p>`).join("")}</div></section>
        <section class="side-panel"><div class="panel-heading small-heading"><div><span class="panel-kicker">SAVE & SHARE</span><h2>Your maps</h2></div></div><div class="map-actions"><button class="button primary" data-action="save-map">Save this map</button><button class="button secondary" data-action="share-map">Share link</button><button class="button quiet" data-action="export-map">Export JSON</button><label class="button quiet file-button">Import JSON<input type="file" id="map-import" accept="application/json,.json"/></label></div><div class="saved-map-list">${maps.map((saved,index)=>`<button data-action="load-map" data-map-index="${index}"><span>⌖</span><span>${escapeHtml(saved.name ?? `Map ${index+1}`)}</span><small>OPEN →</small></button>`).join("") || `<small>No saved maps yet.</small>`}</div></section>
      </aside>
    </div><div class="editor-bottom-note">Map JSON carries board terrain, number tokens, and port settings. Share links encode the map in the URL.</div>
  </section>`;
}

function applyBoardCamera() {
  const camera = document.querySelector(".board-camera");
  if (camera) camera.style.transform = `translate3d(${boardCamera.x}px,${boardCamera.y}px,0) scale(${boardCamera.zoom})`;
  const label = document.querySelector("#board-zoom-level");
  if (label) label.textContent = `${Math.round(boardCamera.zoom * 100)}%`;
}

function toggleGamePanel(key) {
  expandedSidePanelKey = expandedSidePanelKey === key ? null : key;
  for (const panel of document.querySelectorAll(".side-column > .side-panel")) {
    const open = panel.dataset.panelKey === expandedSidePanelKey;
    const content = panel.querySelector(".panel-collapse-content");
    const toggle = panel.querySelector(".panel-collapse-toggle");
    if (content) content.hidden = !open;
    if (toggle) {
      toggle.setAttribute("aria-expanded", String(open));
      const icon = toggle.querySelector(".panel-collapse-icon");
      if (icon) icon.textContent = open ? "−" : "+";
    }
  }
}

function enhanceGameLayout() {
  const wrap = document.querySelector(".board-wrap");
  const svg = wrap?.querySelector(":scope > .board-svg");
  if (wrap && svg && !wrap.querySelector(".board-viewport")) {
    const viewport = document.createElement("div");
    viewport.className = "board-viewport";
    viewport.setAttribute("aria-label", "Move the board by dragging; zoom with the controls or mouse wheel.");
    const camera = document.createElement("div");
    camera.className = "board-camera";
    wrap.insertBefore(viewport, svg);
    viewport.append(camera);
    camera.append(svg);
  }
  const buildToolbar = document.querySelector(".build-toolbar");
  if (buildToolbar && !buildToolbar.closest(".build-disclosure")) {
    const disclosure = document.createElement("details");
    disclosure.className = "build-disclosure";
    disclosure.open = buildPanelOpen;
    const summary = document.createElement("summary");
    summary.innerHTML = '<span class="disclosure-icon">⌂</span><span><strong>Build and turn actions</strong><small>Choose a piece, trade, or finish your turn</small></span><i>⌄</i>';
    const parent = buildToolbar.parentNode;
    parent.insertBefore(disclosure, buildToolbar);
    disclosure.append(summary, buildToolbar);
    disclosure.addEventListener("toggle", () => { buildPanelOpen = disclosure.open; });
    disclosure.querySelector("summary").addEventListener("click", () => {
      setTimeout(() => { buildPanelOpen = disclosure.open; }, 0);
    });
  }
  const side = document.querySelector(".side-column");
  const sidePanels = side ? Array.from(side.children).filter((panel) => panel.classList.contains("side-panel")) : [];
  for (const panel of sidePanels) {
    if (Array.from(panel.children).some((child) => child.classList.contains("panel-collapse-toggle"))) continue;
    const key = [...panel.classList].find((name) => name !== "side-panel") ?? "table-panel";
    panel.dataset.panelKey = key;
    const title = panel.querySelector("h2")?.textContent?.trim() ?? "Table details";
    const kicker = panel.querySelector(".panel-kicker")?.textContent?.trim() ?? "TABLE";
    const count = panel.querySelector(".hand-count")?.textContent?.replace(/\\s+/g, " ").trim() ?? "";
    const content = document.createElement("div");
    content.className = "panel-collapse-content";
    while (panel.firstChild) content.append(panel.firstChild);
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "panel-collapse-toggle";
    toggle.dataset.action = "toggle-side-panel";
    toggle.dataset.panelKey = key;
    toggle.setAttribute("aria-expanded", String(expandedSidePanelKey === key));
    toggle.innerHTML = '<span class="panel-collapse-copy"><small></small><strong></strong></span><span class="panel-collapse-count"></span><i class="panel-collapse-icon"></i>';
    toggle.querySelector("small").textContent = kicker;
    toggle.querySelector("strong").textContent = title;
    toggle.querySelector(".panel-collapse-count").textContent = count;
    toggle.querySelector(".panel-collapse-icon").textContent = expandedSidePanelKey === key ? "−" : "+";
    content.hidden = expandedSidePanelKey !== key;
    panel.append(toggle, content);
  }
  applyBoardCamera();
}

function render() {
  document.body.classList.toggle("colorblind", colorblind);
  if (screen !== "game") { clearTimeout(botTimer); clearTimeout(turnTimeout); botTimer = null; turnTimeout = null; turnTimerKey = ""; }
  if (screen === "home") renderHome();
  else if (screen === "lobby") renderLobby();
  else if (screen === "game") {
    renderGame();
    enhanceGameLayout();
    if (gameState?.extensions.includes("cities_knights")) {
      document.querySelector(".build-toolbar")?.insertAdjacentHTML("beforeend", renderCityImprovements(myPlayer(), myTurn() && !replayViewing, gameState.dice !== null));
      document.querySelector(".award-pills span:nth-child(2)")?.remove();
      const eventTrack = document.createElement("div"); eventTrack.className = "event-track";
      eventTrack.innerHTML = `<span>EVENT ${escapeHtml(gameState.eventDie ?? "—")}</span><i>BARBARIANS ${gameState.barbarianPosition}/7</i>`;
      document.querySelector(".board-wrap")?.insertAdjacentElement("beforebegin", eventTrack);
    }
    const handCount = document.querySelector(".hand-count");
    if (handCount && gameState?.extensions.includes("cities_knights")) handCount.innerHTML = Object.values(myPlayer()?.resources ?? {}).reduce((sum, value) => sum + value, 0) + Object.values(myPlayer()?.commodities ?? {}).reduce((sum, value) => sum + value, 0) + '<small> CARDS</small>';
    if (!replayViewing) { scheduleBots(); scheduleTurnTimer(); }
  }
  else if (screen === "editor") renderEditor();
  if (modal?.type === "host") app.insertAdjacentHTML("beforeend", getLobbyForm());
  else if (modal) { app.insertAdjacentHTML("beforeend", renderModal()); enhanceCityKnightsModal(); }
}

function makeNetwork() {
  if (peerRoom) peerRoom.destroy();
  const room = new PeerRoom(); peerRoom = room;
  room.on("join", ({ playerId, name, resumed }) => {
    room.setGuestName(playerId, name);
    if (gameState) {
      const player = gameState.players[playerId];
      if (player) { player.name = name; player.bot = false; player.difficulty = "normal"; room.broadcastState(gameState); }
    } else lobbyGuests.set(playerId, { name });
    toast(`${name} ${resumed ? "reconnected" : "joined the table"}.`); render();
  });
  room.on("leave", (playerId) => {
    if (gameState?.players[playerId]) { gameState.players[playerId].bot = true; gameState.players[playerId].difficulty = "normal"; room.broadcastState(gameState); toast(`${gameState.players[playerId].name} left. A bot has their seat.`); }
    else lobbyGuests.delete(playerId);
    render();
  });
  room.on("lobby", (guests) => {
    if (!gameState) { for (const guest of guests) if (lobbyGuests.has(guest.playerId)) room.setGuestName(guest.playerId, lobbyGuests.get(guest.playerId).name); render(); }
  });
  room.on("action", (action) => applyAuthoritative(action));
  room.on("state", (state) => { if (replayViewing) replayLiveState = state; else gameState = state; fogViewEnabled = state.extensions.includes("fog") && !spectatorMode; screen = "game"; saveSnapshot({ gameState: state, localPlayerId, roomCode: peerRoom?.roomCode ?? null, isHost: !!peerRoom?.isHost, spectator: spectatorMode }); render(); });
  room.on("seat", ({ playerId, spectator }) => { spectatorMode = !!spectator; localPlayerId = spectatorMode ? -1 : playerId; if (playerId !== null) localStorage.setItem(`catan-seat-${room.roomCode}`, String(playerId)); });
  room.on("error", (message) => toast(message, "error"));
  room.on("disconnect", (message) => { toast(message, "error"); screen = "home"; spectatorMode = false; render(); });
  return room;
}

function saveGame() {
  if (!gameState || replayViewing) return;
  saveSnapshot({ gameState, localPlayerId, roomCode: peerRoom?.roomCode ?? null, isHost: !!peerRoom?.isHost, spectator: spectatorMode });
  toast("Game saved in this browser.");
}

function enterReplay() {
  if (!gameState?.replayStart || !gameState.actionHistory?.length) { toast("This table has no recorded turns to replay yet."); return; }
  clearTimeout(botTimer); clearTimeout(turnTimeout); botTimer = null; turnTimeout = null; turnTimerKey = "";
  replayLiveState = gameState;
  replayActions = [...gameState.actionHistory]; replayIndex = 0; replayViewing = true;
  gameState = structuredClone(replayLiveState.replayStart);
  gameState.replayStart = structuredClone(replayLiveState.replayStart); gameState.actionHistory = [];
  buildMode = null; selectedKnightSource = null; selectedShipEdge = null;
  modal = { type: "replay" }; render();
}

function seekReplay(index) {
  if (!replayLiveState?.replayStart) return;
  const target = Math.max(0, Math.min(replayActions.length, index));
  let state = structuredClone(replayLiveState.replayStart);
  state.replayStart = structuredClone(replayLiveState.replayStart); state.actionHistory = [];
  for (let step = 0; step < target; step++) state = reduceGame(state, replayActions[step]);
  gameState = state; replayIndex = target; modal = { type: "replay" }; render();
}

function exitReplay() {
  if (!replayViewing) return;
  gameState = replayLiveState; replayLiveState = null; replayActions = []; replayIndex = 0; replayViewing = false; modal = null; render();
}

function applyAuthoritative(action) {
  if (!gameState) return;
  if (replayViewing) {
    try { replayLiveState = reduceGame(replayLiveState ?? gameState, action); if (peerRoom?.isHost) peerRoom.broadcastState(replayLiveState); saveSnapshot({ gameState: replayLiveState, localPlayerId, roomCode: peerRoom?.roomCode ?? null, isHost: !!peerRoom?.isHost, spectator: spectatorMode }); }
    catch { /* Keep the replay view stable if an unrelated table action arrives. */ }
    return;
  }
  try {
    gameState = reduceGame(gameState, action);
    if (peerRoom?.isHost) peerRoom.broadcastState(gameState);
    if (action.playerId === localPlayerId && ["roll", "setup_settlement", "build_settlement", "build_city"].includes(action.type)) playTick(action.type === "roll" ? 220 : 390);
    saveQuietly(); render();
  } catch (error) {
    if (action.playerId === localPlayerId || !peerRoom || peerRoom.isHost) toast(error.message, "error");
  }
}

function perform(type, data = {}) {
  if (!gameState) return;
  if (replayViewing) { toast("Close the replay to return to the live table."); return; }
  if (spectatorMode) { toast("Spectators can watch but cannot take actions."); return; }
  const action = { type, playerId: localPlayerId, ...data };
  if (peerRoom && !peerRoom.isHost) peerRoom.sendAction(action);
  else applyAuthoritative(action);
}

function saveQuietly() {
  saveSnapshot({ gameState, localPlayerId, roomCode: peerRoom?.roomCode ?? null, isHost: !!peerRoom?.isHost, spectator: spectatorMode });
}

async function resumeSavedGame(savedId = "") {
  const saved = savedTableList().find((entry) => entry.id === savedId) ?? readJson(SAVE_KEY, null);
  if (!saved?.gameState) throw new Error("There is no saved table in this browser.");
  if (saved.roomCode && !saved.isHost) {
    localStorage.setItem(`catan-seat-${saved.roomCode}`, String(saved.localPlayerId ?? 1));
    await joinRoom(saved.roomCode, !!saved.spectator); return;
  }
  gameState = saved.gameState; localPlayerId = 0; spectatorMode = false; fogViewEnabled = gameState.extensions.includes("fog");
  if (saved.roomCode && saved.isHost) {
    peerRoom = makeNetwork(); isOnlineHost = true; screen = "game";
    await peerRoom.createHost({ maxSeats: gameState.players.length, roomCode: saved.roomCode });
    peerRoom.hostBegin(gameState);
  } else peerRoom = null;
  screen = "game"; render(); toast("Saved game restored on this browser.");
}

function startPractice() {
  peerRoom?.destroy(); peerRoom = null; isOnlineHost = false; localPlayerId = 0; spectatorMode = false;
  const map = mapForGame();
  gameState = createGame({ names: [playerName], botCount: 3, settings: lobbySettings, extensions: currentExtensions(), customMap: map, teams: selectedExtensions.has("teams"), tbScenario: lobbySettings.tbScenario });
  fogViewEnabled = gameState.extensions.includes("fog"); revealedBefore = new Set();
  screen = "game"; modal = null; setStatus("Practice table"); render();
}

async function createOnlineRoom() {
  setName(document.querySelector("#profile-name")?.value ?? playerName);
  lobbyGuests = new Map(); gameState = null; localPlayerId = 0; screen = "lobby"; isOnlineHost = true; spectatorMode = false;
  const requestedSeats = document.querySelector("#start-seats")?.value; if (requestedSeats) lobbySeats = Math.max(2, Math.min(8, Number(requestedSeats)));
  render();
  const room = makeNetwork();
  try { await room.createHost({ maxSeats: lobbySeats }); toast(`Room ${room.roomCode} is ready.`); render(); }
  catch (error) { peerRoom = null; screen = "home"; toast(error.message, "error"); render(); }
}

async function joinRoom(code, spectate = false) {
  const normalized = code.trim().toUpperCase(); if (!normalized) { toast("Enter a room code first.", "error"); return; }
  const room = makeNetwork(); screen = "lobby"; isOnlineHost = false; setStatus("Connecting to the table…"); render();
  const resumeId = localStorage.getItem(`catan-seat-${normalized}`);
  spectatorMode = spectate;
  try { await room.join(normalized, playerName, spectate || resumeId === null ? null : Number(resumeId), spectate); screen = "lobby"; toast(spectate ? "Connected as a spectator." : "Connected. Waiting for the host."); render(); }
  catch (error) { room.destroy(); peerRoom = null; screen = "home"; spectatorMode = false; toast(error.message, "error"); render(); }
}

function startOnlineGame() {
  if (!peerRoom?.isHost) return;
  if (selectedExtensions.has("teams") && ![4,6,8].includes(lobbySeats)) { toast("Team tables use 4, 6, or 8 seats.", "error"); return; }
  const humans = [{ id: 0, name: playerName }, ...[...lobbyGuests.entries()].sort((a,b)=>a[0]-b[0]).map(([id,guest])=>({ id, name: guest.name }))];
  const names = humans.map((entry) => entry.name);
  const botCount = fillOpenSeatsWithBots ? Math.max(0, lobbySeats - names.length) : 0;
  const map = mapForGame();
  gameState = createGame({ names, botCount, settings: lobbySettings, extensions: currentExtensions(), customMap: map, teams: selectedExtensions.has("teams"), tbScenario: lobbySettings.tbScenario });
  fogViewEnabled = gameState.extensions.includes("fog"); revealedBefore = new Set();
  const assigned = new Set();
  for (const [index, entry] of humans.entries()) { gameState.players[index].id = entry.id; gameState.players[index].color = ["#e87955", "#4aa9a1", "#d7ae4f", "#9278cc", "#5681bc", "#d26c94", "#a4b85d", "#cb7a3a"][entry.id]; assigned.add(entry.id); }
  let nextId = 0;
  for (const player of gameState.players.filter((entry) => entry.bot)) { while (assigned.has(nextId)) nextId++; player.id = nextId; player.color = ["#e87955", "#4aa9a1", "#d7ae4f", "#9278cc", "#5681bc", "#d26c94", "#a4b85d", "#cb7a3a"][nextId]; assigned.add(nextId); }
  gameState.players.sort((a, b) => a.id - b.id);
  if (gameState.teams) gameState.players.forEach((player) => { player.team = player.id % 2; });
  gameState.setupOrder = gameState.extensions.includes("explorers_pirates")
    ? [...gameState.players.map((p) => p.id), ...gameState.players.map((p) => p.id).reverse(), ...gameState.players.flatMap((p) => [p.id, p.id])]
    : [...gameState.players.map((p) => p.id), ...gameState.players.map((p) => p.id).reverse()];
  gameState.currentPlayer = gameState.players[0].id;
  gameState.replayStart = structuredClone(gameState);
  screen = "game"; peerRoom.hostBegin(gameState); render();
}

function scheduleBots() {
  clearTimeout(botTimer);
  if (!gameState || gameState.gameOver || !peerRoom?.isHost && screen !== "game") return;
  if (peerRoom && !peerRoom.isHost) return;
  const botReply = gameState.offers.find((offer) => gameState.players.find((player) => player.id === offer.to)?.bot);
  const candidate = botReply?.to ?? (gameState.phase === "discard" ? gameState.pendingDiscards.find((entry) => gameState.players.find((player) => player.id === entry.playerId)?.bot)?.playerId : gameState.phase === "gold_choice" ? gameState.pendingGoldChoices[0]?.playerId : gameState.phase === "progress_choice" ? gameState.pendingDefenseRewards?.[0] : gameState.phase === "progress_discard" ? (gameState.pendingProgressDiscards?.[0] ?? gameState.currentPlayer) : (["move_robber", "steal", "steal_pirate"].includes(gameState.phase) ? gameState.robberOwner : gameState.currentPlayer));
  if (candidate === undefined || !gameState.players[candidate]?.bot) return;
  botTimer = setTimeout(() => {
    if (!gameState) return;
    const action = chooseBotAction(gameState, candidate);
    if (action) applyAuthoritative(action);
  }, 720);
}

function scheduleTurnTimer() {
  if (peerRoom && !peerRoom.isHost) return;
  const settings = gameState?.settings;
  const timedAction = gameState?.phase === "paired_action" || (gameState?.phase === "main" && gameState.dice !== null) || gameState?.phase === "movement" || gameState?.phase === "barbarian_movement" || gameState?.phase === "wagon_vote" || gameState?.phase === "ep_pirate_move" || gameState?.phase === "ep_pirate_place";
  if (!gameState || gameState.gameOver || !timedAction || !settings?.turnTimer) { clearTimeout(turnTimeout); turnTimerKey = ""; return; }
  const key = `${gameState.gameId ?? "saved"}:${gameState.turn}:${gameState.currentPlayer}:${gameState.phase}:${gameState.dice}`;
  if (turnTimerKey === key) return;
  clearTimeout(turnTimeout); turnTimerKey = key;
  turnTimeout = setTimeout(() => {
    if (screen === "game" && gameState && (gameState.phase === "movement" || gameState.phase === "barbarian_movement" || gameState.phase === "wagon_vote" || gameState.phase === "ep_pirate_move" || gameState.phase === "ep_pirate_place" || gameState.phase === "paired_action" || (gameState.phase === "main" && gameState.dice !== null)) && `${gameState.gameId ?? "saved"}:${gameState.turn}:${gameState.currentPlayer}:${gameState.phase}:${gameState.dice}` === key) {
      const vote = gameState.expansions.traders_barbarians?.merchantTrains?.pendingVote;
      const action = gameState.phase === "wagon_vote" ? { type: "submit_wagon_vote", playerId: gameState.currentPlayer, edgeId: vote?.legalEdges?.[0], wool: 0, wheat: 0 } : gameState.phase === "movement" ? { type: "finish_movement" } : gameState.phase === "barbarian_movement" ? { type: "finish_barbarian_movement" } : gameState.phase === "ep_pirate_move" ? { type: "move_ep_pirate", tileId: legalExplorerPirateTiles(gameState)[0] } : gameState.phase === "ep_pirate_place" ? { type: "place_ep_pirate", tileId: legalExplorerPirateTiles(gameState)[0] } : { type: "end_turn" };
      if (action) applyAuthoritative({ ...action, playerId: gameState.currentPlayer });
    }
  }, Number(settings.turnTimer) * 1000);
}

function playTick(frequency = 330) {
  if (!soundOn) return;
  try { const context = new AudioContext(); const oscillator = context.createOscillator(); const gain = context.createGain(); oscillator.frequency.value = frequency; oscillator.type = "sine"; gain.gain.value = .035; oscillator.connect(gain); gain.connect(context.destination); oscillator.start(); gain.gain.exponentialRampToValueAtTime(.001, context.currentTime + .12); oscillator.stop(context.currentTime + .12); oscillator.onended = () => context.close(); } catch { /* Audio is an optional enhancement. */ }
}

function downloadText(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type })); const link = document.createElement("a"); link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function encodeMap(map) { const bytes = new TextEncoder().encode(JSON.stringify(map)); let binary = ""; bytes.forEach((b) => binary += String.fromCharCode(b)); return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", ""); }
function decodeMap(value) { try { const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/")); const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0)); return JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; } }
function getMapFromUrl() { const params = new URLSearchParams(location.search); const code = params.get("map"); return code ? decodeMap(code) : null; }
function openEditor() { screen = "editor"; modal = null; editorSelection = 0; render(); }

function editorMapWithTiles(tiles, extras = {}) {
  const board = createBoard({ customMap: { tiles } });
  const generated = mapForSharing(board);
  const oldPorts = editorMap.ports ?? [];
  const ports = generated.ports.map((port, index) => {
    const old = oldPorts[index];
    return old ? { ...port, ratio: old.ratio, resource: old.resource } : port;
  });
  return { ...editorMap, ...extras, ...generated, ports };
}

function reshapeEditorMap() {
  const shape = document.querySelector("#map-shape")?.value ?? editorMap.shape ?? "hex";
  const size = Number(document.querySelector("#map-size")?.value ?? editorMap.size ?? 2);
  const oldTiles = new Map(editorMap.tiles.map((tile) => [`${tile.q}:${tile.r}`, tile]));
  const fresh = newEditorBoard({ shape, size });
  const tiles = fresh.tiles.map((tile) => ({ ...tile, ...(oldTiles.get(`${tile.q}:${tile.r}`) ?? {}) }));
  const selected = editorMap.tiles[editorSelection];
  editorMap = editorMapWithTiles(tiles, { shape, size });
  editorSelection = Math.max(0, editorMap.tiles.findIndex((tile) => tile.q === selected?.q && tile.r === selected?.r));
  toast("Map shape and size updated. Existing matching hexes were kept.");
  render();
}

function addEditorHex() {
  const dirs = [{ q: 1, r: 0 }, { q: 1, r: -1 }, { q: 0, r: -1 }, { q: -1, r: 0 }, { q: -1, r: 1 }, { q: 0, r: 1 }];
  const coords = new Set(editorMap.tiles.map((tile) => `${tile.q}:${tile.r}`));
  const candidates = new Map();
  for (const tile of editorMap.tiles) for (const dir of dirs) {
    const q = tile.q + dir.q; const r = tile.r + dir.r; const key = `${q}:${r}`;
    if (coords.has(key)) continue;
    candidates.set(key, { q, r, neighbors: (candidates.get(key)?.neighbors ?? 0) + 1 });
  }
  const choice = [...candidates.values()].sort((a, b) => b.neighbors - a.neighbors || Math.abs(a.q) + Math.abs(a.r) - Math.abs(b.q) - Math.abs(b.r))[0];
  if (!choice) return;
  editorMap = editorMapWithTiles([...editorMap.tiles, { q: choice.q, r: choice.r }]);
  editorSelection = editorMap.tiles.findIndex((tile) => tile.q === choice.q && tile.r === choice.r);
  render();
}

function removeEditorHex() {
  if (editorMap.tiles.length <= 7) { toast("Keep at least 7 hexes on a map.", "error"); return; }
  const removed = editorMap.tiles[editorSelection];
  const tiles = editorMap.tiles.filter((_, index) => index !== editorSelection);
  editorMap = editorMapWithTiles(tiles);
  editorSelection = Math.min(editorSelection, editorMap.tiles.length - 1);
  toast(`Removed hex at ${removed?.q}, ${removed?.r}.`);
  render();
}

function clickGameBoard(event) {
  if (!gameState) return;
  const hit = event.target.closest("[data-tile],[data-vertex],[data-edge],[data-ship-edge],[data-barbarian-knight-edge]"); if (!hit) return;
  if (hit.hasAttribute("data-tile") && gameState.phase === "ep_pirate_move" && myTurn()) { try { perform("move_ep_pirate", { tileId: Number(hit.dataset.tile) }); } catch (error) { toast(error.message, "error"); } return; }
  if (hit.hasAttribute("data-tile") && gameState.phase === "ep_pirate_place" && myTurn()) { try { perform("place_ep_pirate", { tileId: Number(hit.dataset.tile) }); } catch (error) { toast(error.message, "error"); } return; }
  if (hit.hasAttribute("data-tile") && buildMode === "unload_crew" && gameState.phase === "movement" && myTurn() && selectedShipEdge !== null) { try { perform("unload_ep_crew", { edgeId: selectedShipEdge, tileId: Number(hit.dataset.tile) }); selectedShipEdge = null; render(); } catch (error) { toast(error.message, "error"); } return; }
  if (hit.hasAttribute("data-tile") && ["load_fish", "load_spice"].includes(buildMode) && gameState.phase === "movement" && myTurn() && selectedShipEdge !== null) { try { perform(buildMode === "load_fish" ? "load_ep_fish" : "load_ep_spice", { edgeId: selectedShipEdge, tileId: Number(hit.dataset.tile) }); selectedShipEdge = null; render(); } catch (error) { toast(error.message, "error"); } return; }
  if (hit.hasAttribute("data-tile") && gameState.phase === "move_robber" && gameState.robberOwner === localPlayerId) { const movingPirate = gameState.robberMovement === "knight_pirate" || (robberChoice === "pirate" && gameState.robberMovement === "roll"); perform(movingPirate ? "move_pirate" : "move_robber", { tileId: Number(hit.dataset.tile) }); buildMode = null; robberChoice = "robber"; return; }
  if (hit.hasAttribute("data-barbarian-knight-edge") && gameState.phase === "barbarian_movement" && myTurn() && buildMode?.startsWith("barbarian_move")) { selectedBarbarianKnightEdge = Number(hit.dataset.barbarianKnightEdge); render(); return; }
  if (hit.hasAttribute("data-ship-edge")) {
    if (buildMode === "load_settler" && myTurn() && gameState.phase === "main") { perform("build_settler", { edgeId: Number(hit.dataset.shipEdge) }); buildMode = null; render(); return; }
    if (buildMode === "load_crew" && myTurn() && gameState.phase === "main") { try { perform("load_ep_crew", { edgeId: Number(hit.dataset.shipEdge) }); render(); } catch (error) { toast(error.message, "error"); } return; }
    if (buildMode === "unload_crew" && myTurn() && gameState.phase === "movement") { selectedShipEdge = Number(hit.dataset.shipEdge); render(); return; }
    if (["load_fish", "load_spice"].includes(buildMode) && myTurn() && gameState.phase === "movement") { selectedShipEdge = Number(hit.dataset.shipEdge); render(); return; }
    if (buildMode === "deliver_cargo" && myTurn() && gameState.phase === "movement") { try { perform("deliver_ep_cargo", { edgeId: Number(hit.dataset.shipEdge) }); buildMode = null; render(); } catch (error) { toast(error.message, "error"); } return; }
    if (buildMode === "chase_ep_pirate" && myTurn() && gameState.phase === "movement") { try { perform("chase_ep_pirate", { edgeId: Number(hit.dataset.shipEdge) }); } catch (error) { toast(error.message, "error"); } buildMode = null; render(); return; }
    if (buildMode === "move_ship" && myTurn()) { selectedShipEdge = Number(hit.dataset.shipEdge); render(); return; }
    if (buildMode === "ship" && myTurn() && gameState.extensions.includes("explorers_pirates") && myPlayer()?.pieces.ships >= 3) { selectedShipEdge = Number(hit.dataset.shipEdge); render(); return; }
    return;
  }
  if (hit.hasAttribute("data-vertex")) {
    const vertexId = Number(hit.dataset.vertex);
    if (gameState.phase === "knight_displace" && gameState.currentPlayer === localPlayerId) { perform("relocate_displaced_knight", { toVertex: vertexId }); return; }
    if (buildMode === "chase_robber" && myTurn() && ["main", "paired_action"].includes(gameState.phase)) { perform("chase_robber", { vertexId }); buildMode = null; return; }
    if (buildMode === "chase_pirate" && myTurn() && ["main", "paired_action"].includes(gameState.phase)) { perform("chase_pirate", { vertexId }); buildMode = null; return; }
    if (buildMode === "move_knight" && gameState.phase === "main" && myTurn()) {
      if (legalKnightMoves(gameState, localPlayerId, vertexId).length) { selectedKnightSource = vertexId; render(); return; }
      if (selectedKnightSource !== null && legalKnightMoves(gameState, localPlayerId, selectedKnightSource).some((move) => move.toVertex === vertexId)) { perform("move_knight", { fromVertex: selectedKnightSource, toVertex: vertexId }); selectedKnightSource = null; buildMode = null; render(); return; }
      toast("Choose one of your active knights, then a highlighted intersection."); return;
    }
    if (gameState.phase === "setup_settlement" && gameState.currentPlayer === localPlayerId) perform("setup_settlement", { vertexId });
    else if (gameState.phase === "main" && myTurn() && buildMode === "harbor") { perform("build_harbor", { vertexId }); buildMode = null; }
    else if (gameState.phase === "movement" && myTurn() && buildMode === "found_settlement") { perform("found_settlement", { vertexId }); buildMode = null; }
    else if (["main", "paired_action", "between_build"].includes(gameState.phase) && myTurn() && buildMode === "settlement") { perform("build_settlement", { vertexId }); buildMode = null; }
    else if (["main", "paired_action", "between_build"].includes(gameState.phase) && myTurn() && buildMode === "city") { perform("build_city", { vertexId }); buildMode = null; }
    else if (["main", "paired_action"].includes(gameState.phase) && myTurn() && buildMode === "knight") { perform("build_knight", { vertexId }); buildMode = null; }
    else if (["main", "paired_action"].includes(gameState.phase) && myTurn() && buildMode === "activate_knight") { perform("activate_knight", { vertexId }); buildMode = null; }
    else if (gameState.phase === "move_robber") toast("Choose a hex to move the robber.");
  }
  if (hit.hasAttribute("data-edge")) {
    const edgeId = Number(hit.dataset.edge);
  if (gameState.phase === "setup_road" && gameState.currentPlayer === localPlayerId) { perform(buildMode === "setup_ship" ? "setup_ship" : "setup_road", { edgeId }); buildMode = null; }
    else if (gameState.phase === "setup_ship" && gameState.currentPlayer === localPlayerId) perform("setup_ship", { edgeId });
    else if (gameState.phase === "barbarian_movement" && myTurn() && buildMode?.startsWith("barbarian_move") && selectedBarbarianKnightEdge !== null) {
      try { perform("move_barbarian_knight", { fromEdge: selectedBarbarianKnightEdge, toEdge: edgeId, fast: buildMode.endsWith("5") }); selectedBarbarianKnightEdge = null; render(); }
      catch (error) { toast(error.message, "error"); }
    }
    else if (["main", "paired_action", "between_build"].includes(gameState.phase) && myTurn() && buildMode === "road") { perform("build_road", { edgeId }); if (gameState.freeRoads <= 0) buildMode = null; }
    else if (["main", "paired_action", "between_build"].includes(gameState.phase) && myTurn() && buildMode === "bridge") { perform("build_bridge", { edgeId }); buildMode = null; }
    else if (["main", "paired_action", "between_build"].includes(gameState.phase) && myTurn() && buildMode === "ship") { perform("build_ship", { edgeId, ...(gameState.extensions.includes("explorers_pirates") && myPlayer()?.pieces.ships >= 3 && selectedShipEdge !== null ? { replaceEdgeId: selectedShipEdge } : {}) }); selectedShipEdge = null; if (gameState.freeRoads <= 0) buildMode = null; }
    else if (["main", "paired_action", "movement"].includes(gameState.phase) && myTurn() && buildMode === "move_ship" && selectedShipEdge !== null) { perform("move_ship", { fromEdge: selectedShipEdge, toEdge: edgeId }); selectedShipEdge = null; buildMode = null; }
  }
  render();
}

function updateEditor(event) {
  if (event.target.id === "edit-terrain") {
    editorMap.tiles[editorSelection].terrain = event.target.value;
    if (["desert", "sea", "swamp", "oasis", "castle"].includes(event.target.value)) editorMap.tiles[editorSelection].number = null;
    else if (!editorMap.tiles[editorSelection].number) editorMap.tiles[editorSelection].number = 5;
    render();
  } else if (event.target.id === "edit-number") {
    editorMap.tiles[editorSelection].number = event.target.value === "none" ? null : Number(event.target.value);
    render();
  } else if (event.target.id === "map-name") {
    editorMap.name = event.target.value;
  } else if (event.target.matches("[data-port]")) {
    const [ratio, resource] = event.target.value.split(":"); editorMap.ports[Number(event.target.dataset.port)] = { ...editorMap.ports[Number(event.target.dataset.port)], ratio: Number(ratio), resource: resource === "any" ? null : resource }; render();
  } else if (event.target.id === "seat-count") {
    const requested = Number(event.target.value);
    if (requested < lobbyGuests.size + 1) { toast("Seat count must include everyone already connected.", "error"); render(); return; }
    lobbySeats = requested; if (peerRoom) peerRoom.maxSeats = lobbySeats; render();
  } else if (event.target.matches("[data-layout]")) {
    const requestedMode = event.target.value;
    if (selectedExtensions.has("seafarers") && requestedMode !== "random" && !mapHasSea(mapForMode(requestedMode))) {
      toast("Seafarers needs sea hexes. Choose the generated archipelago or add sea to your custom map.", "error");
      selectedMode = "random"; render(); return;
    }
    selectedMode = requestedMode; render();
  } else if (event.target.matches("[data-setting]")) {
    const key = event.target.dataset.setting;
    lobbySettings[key] = event.target.type === "checkbox" ? event.target.checked : ["botDifficulty", "setupVariant", "tbScenario", "epMission", "seafarersScenario"].includes(key) ? event.target.value : Number.parseInt(event.target.value, 10);
    if (key === "target") targetCustomized = true;
    if (["tbScenario", "epMission", "seafarersScenario"].includes(key) && !targetCustomized) lobbySettings.target = defaultTargetFor();
    lobbySettings.targetCustomized = targetCustomized;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(lobbySettings));
    render();
  }
}

function formValues(form) { return Object.fromEntries(new FormData(form).entries()); }

app.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || !event.target.closest(".board-viewport")) return;
  boardDrag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: boardCamera.x, originY: boardCamera.y, moved: false, viewport: event.target.closest(".board-viewport") };
});
window.addEventListener("pointermove", (event) => {
  if (!boardDrag || event.pointerId !== boardDrag.pointerId) return;
  const dx = event.clientX - boardDrag.startX, dy = event.clientY - boardDrag.startY;
  if (Math.abs(dx) + Math.abs(dy) > 5) boardDrag.moved = true;
  if (boardDrag.moved) {
    boardCamera.x = boardDrag.originX + dx;
    boardCamera.y = boardDrag.originY + dy;
    boardDrag.viewport.classList.add("is-dragging");
    applyBoardCamera();
    event.preventDefault();
  }
});
window.addEventListener("pointerup", (event) => {
  if (!boardDrag || event.pointerId !== boardDrag.pointerId) return;
  if (boardDrag.moved) {
    ignoreNextBoardClick = true;
    setTimeout(() => { ignoreNextBoardClick = false; }, 0);
  }
  boardDrag.viewport.classList.remove("is-dragging");
  boardDrag = null;
});
window.addEventListener("pointercancel", () => { if (boardDrag?.viewport) boardDrag.viewport.classList.remove("is-dragging"); boardDrag = null; });
app.addEventListener("wheel", (event) => {
  if (!event.target.closest(".board-viewport")) return;
  event.preventDefault();
  boardCamera.zoom = Math.max(0.65, Math.min(2.2, boardCamera.zoom * (event.deltaY < 0 ? 1.08 : 0.92)));
  applyBoardCamera();
}, { passive: false });

app.addEventListener("click", async (event) => {
  if (screen === "editor" && event.target.closest(".editor-svg [data-tile]")) { editorSelection = Number(event.target.closest(".editor-svg [data-tile]").dataset.tile); render(); return; }
  if (screen === "game" && ignoreNextBoardClick && event.target.closest(".board-svg")) { event.preventDefault(); return; }
  if (screen === "game" && event.target.closest(".board-svg") && !event.target.closest("[data-action]")) { clickGameBoard(event); return; }
  const button = event.target.closest("[data-action], [data-extension]"); if (!button) return;
  const action = button.dataset.action;
  if (action === "toggle-side-panel") { toggleGamePanel(button.dataset.panelKey); return; }
  if (action === "zoom-map") { boardCamera.zoom = Math.max(0.65, Math.min(2.2, boardCamera.zoom + Number(button.dataset.step) * 0.15)); applyBoardCamera(); return; }
  if (action === "reset-map-view") { boardCamera = { zoom: 1, x: 0, y: 0 }; applyBoardCamera(); return; }
  if (action === "open-build-menu") { const details = document.querySelector(".build-disclosure"); if (details) { details.open = true; buildPanelOpen = true; details.scrollIntoView({ behavior: "smooth", block: "center" }); } return; }
  if (button.dataset.extension) {
    const id = button.dataset.extension; const wasSelected = selectedExtensions.has(id);
    if (!wasSelected && ((id === "seafarers" && selectedExtensions.has("explorers_pirates")) || (id === "explorers_pirates" && selectedExtensions.has("seafarers")))) { toast("Official rules do not combine Seafarers with Explorers & Pirates because their ship rules conflict.", "error"); return; }
    if (!wasSelected && selectedExtensions.has("traders_barbarians") && lobbySettings.tbScenario === "barbarian_attack" && ["seafarers", "cities_knights"].includes(id)) { toast("This Barbarian Attack combination is not playable yet. Choose another Traders & Barbarians scenario first.", "error"); return; }
    if (!wasSelected && id === "explorers_pirates" && (selectedExtensions.has("cities_knights") || selectedExtensions.has("traders_barbarians"))) { toast("Land Ho! currently runs with the core game only; Cities & Knights and Traders & Barbarians combinations are still being built.", "error"); return; }
    if (!wasSelected && ["cities_knights", "traders_barbarians"].includes(id) && selectedExtensions.has("explorers_pirates")) { toast("This Land Ho! adaptation does not combine with Cities & Knights or Traders & Barbarians yet.", "error"); return; }
    if (wasSelected) selectedExtensions.delete(id); else selectedExtensions.add(id);
    if (!wasSelected && id === "explorers_pirates") selectedMode = "random";
    let mapNotice = "";
    if (!wasSelected && id === "seafarers" && !mapHasSea(mapForMode())) {
      selectedMode = "random";
      mapNotice = " Using the generated Seafarers archipelago because the selected map has no sea.";
    }
    localStorage.setItem(MODULES_KEY, JSON.stringify([...selectedExtensions].filter((extension) => extension !== "core")));
    if (!targetCustomized) lobbySettings.target = defaultTargetFor();
    lobbySettings.targetCustomized = targetCustomized;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(lobbySettings));
    toast(`${wasSelected ? "Removed" : "Added"} ${getRuleModules().find((module) => module.id === id)?.name ?? id} ${wasSelected ? "from" : "to"} the next game.${mapNotice}`);
    render(); return;
  }
  switch (action) {
    case "practice": startPractice(); break;
    case "new-room": screen = "home"; modal = { type: "host" }; render(); break;
    case "host-room": createOnlineRoom(); break;
    case "open-host": modal = { type: "host" }; render(); break;
    case "start-game": startOnlineGame(); break;
    case "toggle-bot-fill": fillOpenSeatsWithBots = !fillOpenSeatsWithBots; render(); break;
    case "copy-code": if (peerRoom) { await navigator.clipboard.writeText(makeInviteUrl(peerRoom.roomCode, playerName)); toast("Invite link copied."); } break;
    case "leave-game": peerRoom?.destroy(); peerRoom = null; gameState = null; localPlayerId = 0; spectatorMode = false; screen = "home"; render(); break;
    case "leave-lobby": peerRoom?.destroy(); peerRoom = null; gameState = null; screen = "home"; spectatorMode = false; render(); break;
    case "roll": perform("roll"); break;
    case "steal-from": perform("steal_resource", { victimId: Number(button.dataset.player) }); modal = null; render(); break;
    case "choose-robber": robberChoice = "robber"; render(); break;
    case "choose-pirate": robberChoice = "pirate"; render(); break;
    case "toggle-fog": fogViewEnabled = !fogViewEnabled; revealedBefore = new Set(); render(); break;
    case "start-wonder": perform("start_wonder", { wonderId: button.dataset.wonder }); break;
    case "build-wonder": perform("build_wonder_level"); break;
    case "mode-road": buildMode = buildMode === "road" ? null : "road"; render(); break;
    case "mode-bridge": buildMode = buildMode === "bridge" ? null : "bridge"; render(); break;
    case "mode-ship": buildMode = buildMode === "ship" ? null : "ship"; selectedShipEdge = null; render(); break;
    case "mode-move-ship": buildMode = buildMode === "move_ship" ? null : "move_ship"; selectedShipEdge = null; render(); break;
    case "mode-load-settler": buildMode = buildMode === "load_settler" ? null : "load_settler"; render(); break;
    case "mode-load-crew": buildMode = buildMode === "load_crew" ? null : "load_crew"; selectedShipEdge = null; render(); break;
    case "mode-unload-crew": buildMode = buildMode === "unload_crew" ? null : "unload_crew"; selectedShipEdge = null; render(); break;
    case "mode-load-fish": buildMode = buildMode === "load_fish" ? null : "load_fish"; selectedShipEdge = null; render(); break;
    case "mode-load-spice": buildMode = buildMode === "load_spice" ? null : "load_spice"; selectedShipEdge = null; render(); break;
    case "mode-deliver-cargo": buildMode = buildMode === "deliver_cargo" ? null : "deliver_cargo"; selectedShipEdge = null; render(); break;
    case "roll-ep-fish": try { perform("roll_ep_fish"); } catch (error) { toast(error.message, "error"); } break;
    case "boost-ep-ship": try { perform("boost_ep_ship", { edgeId: Number(button.dataset.edge) }); render(); } catch (error) { toast(error.message, "error"); } break;
    case "ep-cargo-transfer": try { perform("transfer_ep_cargo", { edgeId: Number(button.dataset.edge), vertexId: Number(button.dataset.vertex), kind: button.dataset.kind, direction: button.dataset.direction }); render(); } catch (error) { toast(error.message, "error"); } break;
    case "build-ep-settler": try { perform("build_settler", { vertexId: Number(button.dataset.vertex) }); render(); } catch (error) { toast(error.message, "error"); } break;
    case "build-ep-crew": try { perform("load_ep_crew", { vertexId: Number(button.dataset.vertex) }); render(); } catch (error) { toast(error.message, "error"); } break;
    case "ep-fast-gold": try { perform("ep_fast_gold", { resource: button.dataset.resource }); render(); } catch (error) { toast(error.message, "error"); } break;
    case "mode-chase-ep-pirate": buildMode = buildMode === "chase_ep_pirate" ? null : "chase_ep_pirate"; render(); break;
    case "mode-harbor": buildMode = buildMode === "harbor" ? null : "harbor"; render(); break;
    case "mode-found-settlement": buildMode = buildMode === "found_settlement" ? null : "found_settlement"; render(); break;
    case "mode-settlement": buildMode = buildMode === "settlement" ? null : "settlement"; render(); break;
    case "mode-city": buildMode = buildMode === "city" ? null : "city"; render(); break;
    case "mode-knight": buildMode = buildMode === "knight" ? null : "knight"; render(); break;
    case "mode-activate-knight": buildMode = buildMode === "activate_knight" ? null : "activate_knight"; render(); break;
    case "mode-move-knight": buildMode = buildMode === "move_knight" ? null : "move_knight"; selectedKnightSource = null; render(); break;
    case "mode-barbarian-move3": buildMode = buildMode === "barbarian_move_3" ? null : "barbarian_move_3"; selectedBarbarianKnightEdge = null; render(); break;
    case "mode-barbarian-move5": buildMode = buildMode === "barbarian_move_5" ? null : "barbarian_move_5"; selectedBarbarianKnightEdge = null; render(); break;
    case "mode-chase-robber": buildMode = buildMode === "chase_robber" ? null : "chase_robber"; render(); break;
    case "mode-chase-pirate": buildMode = buildMode === "chase_pirate" ? null : "chase_pirate"; render(); break;
    case "improve-track": perform("improve_city", { track: button.dataset.track }); render(); break;
    case "build-wall": perform("build_city_wall", { vertexId: Number(button.dataset.vertex) }); render(); break;
    case "open-progress": modal = { type: "progress" }; render(); break;
    case "select-progress-card": modal = { type: "progress-action", card: button.dataset.card }; render(); break;
    case "discard-progress": perform("discard_progress", { cardName: button.dataset.card }); modal = null; render(); break;
    case "choose-defense-progress": perform("choose_defense_progress", { track: button.dataset.track }); modal = null; render(); break;
    case "buy-development": perform("buy_development"); break;
    case "end-turn": perform("end_turn"); buildMode = null; break;
    case "finish-movement": perform("finish_movement"); buildMode = null; break;
    case "finish-barbarian-movement": perform("finish_barbarian_movement"); buildMode = null; selectedBarbarianKnightEdge = null; break;
    case "pass-between-build": perform("pass_between_build"); buildMode = null; break;
    case "toggle-chat": chatTeamOnly = !chatTeamOnly; render(); break;
    case "open-trade": if (myTurn() && gameState?.phase === "main" && gameState.dice !== null) { modal = { type: "trade" }; render(); } break;
    case "open-fish": if (myTurn() && ["main","paired_action"].includes(gameState?.phase) && myPlayer()?.fishTokens?.length) { modal = { type: "fish" }; render(); } break;
    case "open-fish-replace": if (myTurn() && gameState?.phase === "main" && myPlayer()?.fishReplacementAvailable && myPlayer()?.fishTokens?.length === 7) { modal = { type: "fish-replace" }; render(); } break;
    case "open-boot": if (myTurn() && gameState?.phase === "main" && myPlayer()?.oldBoot) { modal = { type: "old-boot" }; render(); } break;
    case "open-bank": if (myTurn() && (gameState?.dice !== null || gameState?.phase === "paired_action")) { modal = { type: "bank" }; render(); } break;
    case "open-gold-trade": if (myTurn() && ["main", "paired_action"].includes(gameState?.phase) && myPlayer()?.coins >= 2 && myPlayer()?.coinsUsedThisTurn < 2) { modal = { type: "gold-trade" }; render(); } break;
    case "open-cards": modal = { type: "cards" }; render(); break;
    case "play-card": {
      const card = button.dataset.card;
      if (card === "monopoly" || card === "year_of_plenty") modal = { type: "card-pick", card, picks: [] };
      else { perform("play_development", { card }); modal = null; }
      render(); break;
    }
    case "confirm-card": perform("play_development", { card: modal.card, resource: button.dataset.resource }); modal = null; render(); break;
    case "pick-plenty": modal.picks.push(button.dataset.resource); if (modal.picks.length > 2) modal.picks.shift(); render(); break;
    case "confirm-plenty": if (modal.picks.length === 2) { perform("play_development", { card: "year_of_plenty", resources: modal.picks }); modal = null; render(); } break;
    case "pick-gold": {
      const resource = button.dataset.resource;
      const need = goldChoiceAvailableCount(gameState);
      const alreadyPicked = modal.picks.filter((entry) => entry === resource).length;
      if (modal.picks.length < need && alreadyPicked < gameState.bank[resource]) modal.picks.push(resource);
      render(); break;
    }
    case "confirm-gold": {
      if (modal.picks.length === goldChoiceAvailableCount(gameState)) perform("choose_gold", { resources: modal.picks });
      modal = null; render(); break;
    }
    case "accept-trade": perform("respond_trade", { offerId: Number(button.dataset.offer), accept: true }); modal = null; render(); break;
    case "decline-trade": perform("respond_trade", { offerId: Number(button.dataset.offer), accept: false }); modal = null; render(); break;
    case "close-modal": if (event.target === button || button.classList.contains("modal-close")) { if (replayViewing) exitReplay(); else { modal = null; render(); } } break;
    case "why-build": modal = { type: "why" }; render(); break;
    case "setup-route-road": buildMode = "setup_road"; render(); break;
    case "setup-route-ship": buildMode = "setup_ship"; render(); break;
    case "open-rules": modal = { type: "help" }; render(); break;
    case "open-tutorial": modal = { type: "tutorial", step: 0 }; render(); break;
    case "tutorial-prev": modal.step = Math.max(0, modal.step - 1); render(); break;
    case "tutorial-next": if (modal.step >= 3) modal = null; else modal.step++; render(); break;
    case "open-map": openEditor(); break;
    case "open-bots": modal = { type: "bots", progress: null, results: null, running: false }; render(); break;
    case "back-home": screen = "home"; render(); break;
    case "save-map": {
      editorMap.name = editorMap.name || "My island"; maps = [...maps.filter((map) => map.name !== editorMap.name), JSON.parse(JSON.stringify(editorMap))]; localStorage.setItem(MAPS_KEY, JSON.stringify(maps)); toast("Map saved in this browser."); render(); break;
    }
    case "share-map": {
      const url = new URL(location.href); url.search = ""; url.searchParams.set("map", encodeMap(editorMap));
      await navigator.clipboard.writeText(url.toString()); toast("Shareable map link copied."); break;
    }
    case "export-map": downloadText(`${(editorMap.name || "island").replace(/[^\w-]+/g,"-").toLowerCase()}.json`, JSON.stringify(editorMap, null, 2), "application/json"); break;
    case "load-map": editorMap = JSON.parse(JSON.stringify(maps[Number(button.dataset.mapIndex)])); editorSelection = 0; render(); toast("Map loaded."); break;
    case "reshape-map": reshapeEditorMap(); break;
    case "add-map-hex": addEditorHex(); break;
    case "remove-map-hex": removeEditorHex(); break;
    case "save-game": saveGame(); break;
    case "open-replay": enterReplay(); break;
    case "close-replay": exitReplay(); break;
    case "replay-start": seekReplay(0); break;
    case "replay-prev": seekReplay(replayIndex - 1); break;
    case "replay-next": seekReplay(replayIndex + 1); break;
    case "replay-end": seekReplay(replayActions.length); break;
    case "resume-save": {
      try { await resumeSavedGame(button.dataset.saveId); } catch (error) { toast(`Could not restore the saved game: ${error.message}`, "error"); }
      break;
    }
    case "forget-save": forgetSavedTable(button.dataset.saveId); render(); break;
    case "new-table-tab": {
      const url = new URL(location.href); url.hash = "home"; url.searchParams.delete("room"); url.searchParams.delete("spectator");
      window.open(url.toString(), "_blank", "noopener,noreferrer"); toast("Opened a new table tab. This game stays open here."); break;
    }
    case "export-log": if (gameState) downloadText("island-table-replay.json", JSON.stringify({ version: 2, replayStart: gameState.replayStart, actions: gameState.actionHistory ?? [], result: { gameOver: gameState.gameOver, players: gameState.players.map((player) => ({ id: player.id, name: player.name, points: player.points })) }, log: gameState.log }, null, 2), "application/json"); break;
    case "open-cards": modal = { type: "cards" }; render(); break;
    case "open-rules": modal = { type: "help" }; render(); break;
  }
});

app.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  if (form.id === "join-form") { await joinRoom(form.elements.room.value, form.elements.spectator.checked); }
  else if (form.id === "chat-form") {
    const text = form.elements.message.value.trim(); if (text) perform("chat", { text, teamOnly: chatTeamOnly });
    form.elements.message.value = "";
  } else if (form.id === "caravan-vote-form") {
    const values = formValues(form); perform("submit_caravan_vote", { edgeId: Number(values.edgeId), wool: Number(values.wool), grain: Number(values.grain) });
  } else if (form.id === "wagon-vote-form") {
    const values = formValues(form);
    try { perform("submit_wagon_vote", { edgeId: Number(values.edgeId), wool: Number(values.wool), wheat: Number(values.wheat) }); modal = null; render(); }
    catch (error) { toast(error.message, "error"); }
  } else if (form.id === "barbarian-card-form") {
    const values = formValues(form); const card = gameState.pendingBarbarianCard?.type; const action = {};
    if (["capture"].includes(card)) action.tileId = Number(values.tileId);
    if (["knighthood", "swift_knight"].includes(card)) action.edgeId = Number(values.edgeId);
    if (card === "treason") { action.sourceTileIds = [Number(values.sourceTile1), Number(values.sourceTile2)]; action.destinationTileIds = [Number(values.destinationTile1), Number(values.destinationTile2)]; }
    try { perform("resolve_barbarian_card", action); modal = null; render(); }
    catch (error) { toast(error.message, "error"); }
  } else if (form.id === "trade-form") {
    const values = formValues(form); perform("offer_trade", { targetId: values.targetId === "anyone" ? "anyone" : Number(values.targetId), give: values.give, giveCount: Number(values.giveCount), get: values.get, getCount: Number(values.getCount) }); modal = null; render();
  } else if (form.id === "fish-form") {
    const data = new FormData(form); const fishAction = data.get("fishAction"); const fishTokenIndexes = data.getAll("fishTokenIndexes").map(Number);
    const costs = { remove_robber: 2, remove_pirate: 2, steal: 3, resource: 4, road: 5, ship: 5, development: 7 };
    const total = fishTokenIndexes.reduce((sum,index)=>sum+(myPlayer()?.fishTokens?.[index]??0),0);
    if (total < costs[fishAction]) { toast(`Select fish tokens worth at least ${costs[fishAction]} to pay for that action.`, "error"); return; }
    const action = { fishAction, fishTokenIndexes };
    for (const key of ["targetId", "resource", "track"]) if (data.has(key)) action[key] = key === "targetId" ? Number(data.get(key)) : data.get(key);
    perform("fish_action", action); modal = null; if (fishAction === "road") buildMode = "road"; if (fishAction === "ship") buildMode = "ship"; render();
  } else if (form.id === "fish-replace-form") {
    const values = formValues(form); perform("replace_fish_token", { fishTokenIndex: Number(values.fishTokenIndex) }); modal = null; render();
  } else if (form.id === "old-boot-form") {
    const values = formValues(form); perform("pass_old_boot", { targetId: Number(values.targetId) }); modal = null; render();
  } else if (form.id === "bank-form") {
    const values = formValues(form); perform("bank_trade", { give: values.give, amount: Number(values.amount), get: values.get }); modal = null; render();
  } else if (form.id === "gold-trade-form") {
    const values = formValues(form); perform("trade_gold", { resource: values.resource }); modal = null; render();
  } else if (form.id === "discard-form") {
    const cards = Object.fromEntries([...RESOURCES, ...(gameState?.extensions.includes("cities_knights") ? COMMODITIES : [])].map((resource) => [resource, Number(form.elements[resource].value)])); perform("discard", { cards }); modal = null; render();
  } else if (form.id === "progress-action-form") {
    const cardName = form.dataset.card; const values = new FormData(form); const action = { cardName };
    for (const key of ["total", "vertexId", "targetId", "fromTile", "toTile", "tileId", "edgeId"]) if (values.has(key) && values.get(key) !== "") action[key] = Number(values.get(key));
    for (const key of ["track", "resource", "commodity", "cardType"]) if (values.has(key)) action[key] = values.get(key);
    if (values.has("vertex1") || values.has("vertex2")) action.vertexIds = [values.get("vertex1"), values.get("vertex2")].filter(Boolean).map(Number);
    perform("play_progress", action); modal = null; render();
  } else if (form.id === "host-form") {
    const values = formValues(form); setName(values.name); lobbySeats = Number(values.seats); modal = null; createOnlineRoom();
  } else if (form.id === "bot-sim-form") {
    const values = formValues(form); const settings = { games: Number(values.games), players: Number(values.players), difficulty: values.difficulty, target: lobbySettings.target, extensions: currentExtensions(), tbScenario: lobbySettings.tbScenario, epMission: lobbySettings.epMission, seafarersScenario: lobbySettings.seafarersScenario };
    modal = { type: "bots", running: true, progress: { completed: 0, total: settings.games }, results: null }; render();
    try {
      const results = await runBotSimulation({ ...settings, onProgress: (progress) => { if (modal?.type === "bots") { modal.progress = progress; render(); } } });
      if (modal?.type === "bots") { modal.running = false; modal.progress = null; modal.results = results; render(); }
    } catch (error) {
      if (modal?.type === "bots") { modal.running = false; modal.progress = null; modal.error = error?.message ?? String(error); render(); }
    }
  }
});

app.addEventListener("change", async (event) => {
  if (event.target.id === "map-import" && event.target.files?.[0]) {
    try { const parsed = JSON.parse(await event.target.files[0].text()); if (!Array.isArray(parsed.tiles)) throw new Error("This file has no map tiles."); editorMap = parsed; if (!editorMap.ports?.length) editorMap.ports = newEditorBoard().ports; editorSelection = 0; render(); toast("Map imported."); }
    catch (error) { toast(`Could not import map: ${error.message}`, "error"); }
  } else updateEditor(event);
});

app.addEventListener("input", (event) => {
  if (event.target.id === "rule-search") { searchRules = event.target.value; const cursor = event.target.selectionStart; render(); const input = document.querySelector("#rule-search"); input?.focus(); input?.setSelectionRange(cursor, cursor); }
});

document.querySelector("#sound-toggle").addEventListener("click", (event) => {
  soundOn = !soundOn; localStorage.setItem("catan-sound", String(soundOn)); event.currentTarget.classList.toggle("active", soundOn); toast(soundOn ? "Table sounds on." : "Table sounds off.");
});
document.querySelector("#color-toggle").addEventListener("click", () => { colorblind = !colorblind; localStorage.setItem("catan-colorblind", String(colorblind)); render(); toast(colorblind ? "Colorblind palette enabled." : "Standard player colors restored."); });
document.querySelector("#profile-button").addEventListener("click", () => { const value = window.prompt("What name should the table use?", playerName); if (value !== null) { setName(value); render(); } });
document.querySelector("#profile-button").textContent = playerName.slice(0,1).toUpperCase();
window.addEventListener("storage", (event) => {
  if (screen === "home" && (event.key === TABLES_KEY || event.key?.startsWith(TABLE_PREFIX))) render();
});

function getLobbyForm() {
  return `<div class="modal-backdrop" data-action="close-modal"><section class="modal-card" role="dialog" aria-modal="true"><button class="modal-close" data-action="close-modal">×</button><span class="panel-kicker">START A PRIVATE ROOM</span><h2>Bring your crew.</h2><form class="modal-form host-form" id="host-form"><label>Your name<input name="name" maxlength="24" value="${escapeHtml(playerName)}"/></label><label>Table size<select name="seats">${[2,3,4,5,6,7,8].map((n)=>`<option value="${n}" ${n===4?"selected":""}>${n} players</option>`).join("")}</select></label><button class="button primary" type="submit">Create invite-only room →</button></form><p class="modal-footnote">A room code and invite link appear as soon as the room opens.</p></section></div>`;
}

const originalRender = render;
render = function() { originalRender(); if (modal?.type === "host") app.insertAdjacentHTML("beforeend", getLobbyForm()); };

if (queryMap) { selectedMode = "custom"; editorMap = queryMap; }
document.querySelector("#sound-toggle").classList.toggle("active", soundOn);
render();
