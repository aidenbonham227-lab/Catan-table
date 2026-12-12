import { initializeMerchantTrains } from "./scenarios/merchant-trains.js?v=20261210f";

const registry = new Map();

export function registerRuleModule(module) {
  if (!module?.id || registry.has(module.id)) throw new Error(`Rule module is missing an id or already registered: ${module?.id}`);
  registry.set(module.id, module);
}

export function getRuleModules() {
  return [...registry.values()];
}

export function createRuleSet(ids = ["core"], options = {}) {
  const uniqueIds = [...new Set(["core", ...ids])];
  if (uniqueIds.includes("seafarers") && uniqueIds.includes("explorers_pirates")) throw new Error("Official rules do not combine Seafarers with Explorers & Pirates because their ship rules conflict.");
  const modules = uniqueIds.map((id) => {
    const module = registry.get(id);
    if (!module) throw new Error(`Unknown rules module: ${id}`);
    for (const dependency of module.requires ?? []) if (!uniqueIds.includes(dependency)) throw new Error(`${module.name} requires ${registry.get(dependency)?.name ?? dependency}.`);
    return module;
  });
  return {
    ids: uniqueIds,
    modules,
    options,
    initialize(state) { for (const module of modules) module.initialize?.(state, options); return state; },
    runHook(name, context) { for (const module of modules) module.hooks?.[name]?.(context, options); },
    isEnabled(id) { return uniqueIds.includes(id); },
  };
}

registerRuleModule({ id: "core", name: "Core game", description: "Build, trade, and race to the target score.", implementation: "playable", features: ["5 resources", "ports", "robber", "development cards", "awards"] });
registerRuleModule({ id: "seafarers", name: "Seafarers", description: "Ships, gold fields, the pirate, island discovery, Forgotten Tribe rewards, Cloth for Catan, and the Wonders of Catan. Pirate Islands is still in progress.", implementation: "partial", features: ["ships", "gold-field choices", "island map", "pirate", "discovery points", "Forgotten Tribe rewards", "Cloth for Catan villages", "five Wonders of Catan and island bonuses"], initialize: (state, options) => {
  state.expansions.seafarers = { discoveredIslands: Object.fromEntries(state.players.map((player) => [player.id, []])), scenario: options.seafarersScenario ?? "heading_new_shores", edgeRewards: {}, pendingPorts: Object.fromEntries(state.players.map((player) => [player.id, []])), villages: {}, villageLinks: Object.fromEntries(state.players.map((player) => [player.id, {}])), generalCloth: 10 };
  if (state.expansions.seafarers.scenario === "wonders_of_catan") {
    state.expansions.seafarers.wonders = { claimed: {} };
    state.players.forEach((player) => { player.wonder = null; });
    state.board.vertices.forEach((vertex) => { vertex.wonderMarkers = []; vertex.wonderForbiddenSetup = false; });
    const islandVertices = (islandId) => state.board.vertices.filter((vertex) => vertex.tiles.some((tileId) => state.board.tiles[tileId].terrain !== "sea" && state.board.tiles[tileId].islandId === islandId));
    const pick = (vertices, count) => [...vertices].sort(() => Math.random() - 0.5).slice(0, count);
    const greatWall = pick(islandVertices("world-main"), 5);
    const greatBridge = pick(state.board.vertices.filter((vertex) => vertex.tiles.some((tileId) => {
      const tile = state.board.tiles[tileId]; return tile.terrain !== "sea" && tile.islandId !== "world-main";
    })), 2);
    for (const vertex of greatWall) { vertex.wonderMarkers.push("great_wall"); vertex.wonderForbiddenSetup = true; }
    for (const vertex of greatBridge) { vertex.wonderMarkers.push("great_bridge"); vertex.wonderForbiddenSetup = true; }
    const bridgeNeighbors = new Set(greatBridge.flatMap((vertex) => vertex.edges.flatMap((edgeId) => {
      const edge = state.board.edges[edgeId]; return [edge.a, edge.b];
    })).filter((vertexId) => !greatBridge.some((vertex) => vertex.id === vertexId)));
    for (const vertex of pick([...bridgeNeighbors].map((vertexId) => state.board.vertices[vertexId]), 4)) {
      vertex.wonderMarkers.push("x");
      vertex.wonderForbiddenSetup = true;
    }
    const portEdges = state.board.ports.slice(0, 9);
    const resourcePorts = ["wood", "brick", "sheep", "wheat", "ore"];
    state.board.ports = portEdges.map((port, index) => index < 5
      ? { edge: port.edge, ratio: 2, resource: resourcePorts[index] }
      : { edge: port.edge, ratio: 3, resource: null });
    state.board.pirate = null;
    return;
  }
  if (state.expansions.seafarers.scenario === "cloth_for_catan") {
    for (const tile of state.board.tiles) tile.homeIsland = tile.islandId === "world-main";
    const remote = state.board.tiles.filter((tile) => tile.terrain !== "sea" && tile.islandId !== "world-main" && Number.isInteger(tile.number)).sort(() => Math.random() - 0.5).slice(0, 8);
    for (const tile of remote) { tile.feature = "cloth_village"; state.expansions.seafarers.villages[tile.id] = { cloth: 5 }; }
    state.players.forEach((player) => { player.cloth = 0; });
    return;
  }
  if (state.expansions.seafarers.scenario !== "forgotten_tribe") return;
  state.board.ports = [];
  const seaRoutes = state.board.edges.filter((edge) => edge.tiles.length === 2 && edge.tiles.every((tileId) => state.board.tiles[tileId].terrain === "sea"));
  const fallbackRoutes = state.board.edges.filter((edge) => edge.tiles.some((tileId) => state.board.tiles[tileId].terrain === "sea"));
  const routes = (seaRoutes.length >= 18 ? seaRoutes : fallbackRoutes).sort(() => Math.random() - 0.5);
  const rewards = [...Array(8).fill({ kind: "vp" }), ...Array(4).fill({ kind: "development" }), { kind: "port", resource: "wood" }, { kind: "port", resource: "brick" }, { kind: "port", resource: "sheep" }, { kind: "port", resource: "wheat" }, { kind: "port", resource: "ore" }, { kind: "port", resource: null }];
  rewards.forEach((reward, index) => { if (routes[index]) state.expansions.seafarers.edgeRewards[routes[index].id] = { ...reward }; });
} });
registerRuleModule({ id: "cities_knights", name: "Cities & Knights", description: "Initial cities, commodities, city improvements, barbarian attacks, progress cards, and knight building, activation, and movement.", implementation: "partial", features: ["setup cities", "knights", "commodities", "city improvements", "barbarians", "progress cards", "metropolises"], initialize: (state) => { state.expansions.cities_knights = { barbarianStrength: 0, cityWalls: [], metropolises: {} }; } });
registerRuleModule({ id: "traders_barbarians", name: "Traders & Barbarians", description: "Five scenarios have playable procedural adaptations; the printed scenario maps and several official combinations remain incomplete.", implementation: "partial", features: ["Fishermen of Catan: fish tokens, fishing grounds, Old Boot", "Rivers of Catan: bridges, coins, wealth status", "The Caravans: voting, camel routes, settlement bonuses", "Barbarian Attack: coastal attacks, knights, prisoners", "Merchant Trains: shared wagons, end-of-turn voting, Longest Road links, and building bonuses"], initialize: (state, options) => { state.expansions.traders_barbarians = { scenario: options.tbScenario ?? "fishermen", eventDeck: [] }; if (options.tbScenario === "merchant_trains") initializeMerchantTrains(state); } });
registerRuleModule({ id: "explorers_pirates", name: "Explorers & Pirates", description: "Land Ho!, Pirate Lairs, Fish for Catan, and Spices for Catan procedural scenarios with movable ships, crews, pirate raids, fish hauls, spice sacks, and mission scoring.", implementation: "partial", features: ["harbor settlements", "settler ships", "hidden remote islands", "gold", "pirate lairs", "fish shoals and hauls", "spice farms and sacks", "mission scoring", "build/trade and movement phases"], initialize: (state, options) => { state.expansions.explorers_pirates = { mission: options.epMission ?? "land_ho", revealedTiles: [], missions: [], crews: {}, pirateLairs: {}, piratePlayerId: null, pendingLairTiles: [], missionBonusHolders: {}, fishHaulSupply: 6, spiceSackSupply: state.players.length * 6, fishRollTurn: null }; state.players.forEach((player) => { player.crewSupply = 9; player.epMissionProgress = { pirateLairs: 0, fish: 0, spices: 0 }; player.spiceFarmVisits = []; player.fastGoldUsedTurn = null; }); for (const tile of state.board.tiles.filter((entry) => entry.feature === "lair")) { state.expansions.explorers_pirates.pirateLairs[tile.id] = { crews: [], captured: false, number: tile.number }; tile.number = null; } for (const tile of state.board.tiles.filter((entry) => entry.feature === "spice_farm")) { tile.spiceSacks = state.players.length; tile.spiceCrewOwners = []; tile.spiceSackOwners = []; } } });
registerRuleModule({ id: "teams", name: "Teams", description: "Alternating seats and shared team victory.", implementation: "playable-lite", features: ["2v2", "3v3", "4v4", "team seating", "shared win"], initialize: (state) => { state.players.forEach((player, index) => { player.team = index % 2; }); } });
registerRuleModule({ id: "fog", name: "Hidden tiles", description: "Reveal map tiles as players explore and build.", implementation: "playable-lite", features: ["face-down tiles", "per-player reveal state", "reveal animation"], initialize: (state) => { state.fog = Object.fromEntries(state.players.map((player) => [player.id, []])); } });

export const EXTENSION_GROUPS = [
  { id: "seafarers", title: "Seafarers", tag: "EXPANSION" },
  { id: "cities_knights", title: "Cities & Knights", tag: "EXPANSION" },
  { id: "traders_barbarians", title: "Traders & Barbarians", tag: "5 SCENARIOS" },
  { id: "explorers_pirates", title: "Explorers & Pirates", tag: "EXPANSION" },
  { id: "teams", title: "Teams", tag: "2v2 · 3v3 · 4v4" },
  { id: "fog", title: "Hidden tiles", tag: "HOUSE RULE" },
];
