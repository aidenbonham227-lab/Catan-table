import { createBoard, RESOURCE_FOR_TERRAIN, shuffle } from "./board.js";
import { createRuleSet } from "./rules.js";

export const COLORS = ["#e87955", "#4aa9a1", "#d7ae4f", "#9278cc", "#5681bc", "#d26c94", "#a4b85d", "#cb7a3a"];
export const RESOURCES = ["wood", "brick", "sheep", "wheat", "ore"];
export const COSTS = { road: { wood: 1, brick: 1 }, settlement: { wood: 1, brick: 1, sheep: 1, wheat: 1 }, city: { wheat: 2, ore: 3 }, development: { sheep: 1, wheat: 1, ore: 1 } };
export const RESOURCE_GLYPHS = { wood: "♣", brick: "▰", sheep: "❋", wheat: "✳", ore: "◆" };
export const CARD_NAMES = { knight: "Knight", victory_point: "Victory point", monopoly: "Monopoly", year_of_plenty: "Year of plenty", road_building: "Road building" };
const DEVELOPMENT_DECK = [...Array(14).fill("knight"), ...Array(5).fill("victory_point"), ...Array(2).fill("monopoly"), ...Array(2).fill("year_of_plenty"), ...Array(2).fill("road_building")];
const DEFAULT_SETTINGS = { target: 10, friendlyRobber: false, balancedDice: false, noEarlySevens: false, discardLimit: 7, tradeRatio: 4, turnTimer: 0, botDifficulty: "normal", setupVariant: "standard" };

function blankResources() { return Object.fromEntries(RESOURCES.map((resource) => [resource, 0])); }
function makePlayer(id, name, { bot = false, difficulty = "normal", team = null } = {}) {
  return { id, name, color: COLORS[id], resources: blankResources(), pieces: { roads: 0, settlements: 0, cities: 0 }, structures: [], roads: [], development: [], playedKnights: 0, points: 0, bot, difficulty, team };
}
const note = (state, text, type = "normal") => { state.log.unshift({ text, type, at: Date.now() }); state.log = state.log.slice(0, 36); };
const playerById = (state, id) => state.players.find((player) => player.id === id);
const structureAt = (state, vertexId) => state.players.flatMap((player) => player.structures.map((building) => ({ ...building, playerId: player.id }))).find((building) => building.vertex === vertexId);
const roadAt = (state, edgeId) => state.players.find((player) => player.roads.includes(edgeId));
const hasResources = (player, cost) => Object.entries(cost).every(([resource, count]) => player.resources[resource] >= count);
function pay(state, player, cost) { for (const [resource, count] of Object.entries(cost)) { player.resources[resource] -= count; state.bank[resource] += count; } }
function pipValue(number) { return number ? 6 - Math.abs(7 - number) : 0; }

export function createGame({ names = ["You"], botCount = 3, settings = {}, extensions = ["core"], customMap = null, teams = false, tbScenario } = {}) {
  const options = { ...DEFAULT_SETTINGS, ...settings, tbScenario };
  const players = names.map((name, index) => makePlayer(index, name || `Player ${index + 1}`));
  const desired = Math.min(8, Math.max(players.length, names.length + botCount));
  while (players.length < desired) players.push(makePlayer(players.length, `Bot ${players.length}`, { bot: true, difficulty: options.botDifficulty }));
  if (teams && !extensions.includes("teams")) extensions = [...extensions, "teams"];
  const state = {
    version: 1, gameId: `${Date.now()}-${Math.random().toString(36).slice(2)}`, players, board: createBoard({ customMap, playerCount: players.length }), settings: options, extensions, expansions: {}, teams: teams || extensions.includes("teams"), fog: null,
    phase: "setup_settlement", setupIndex: 0, setupOrder: [...players.map((p) => p.id), ...players.map((p) => p.id).reverse()], turn: 0, round: 0, currentPlayer: players[0].id,
    dice: null, diceDeck: createDiceDeck(), devDeck: shuffle(players.length > 6 ? [...DEVELOPMENT_DECK, ...DEVELOPMENT_DECK] : players.length > 4 ? [...DEVELOPMENT_DECK, ...Array(4).fill("knight"), ...Array(2).fill("victory_point"), "monopoly", "year_of_plenty", "road_building"] : DEVELOPMENT_DECK), bank: Object.fromEntries(RESOURCES.map((resource) => [resource, players.length > 6 ? 30 : players.length > 4 ? 24 : 19])), offers: [], messages: [], log: [], gameOver: null, awardHolders: { road: null, army: null }, pendingDiscards: [], usedDevelopment: false, freeRoads: 0, previousDice: [], lastRoll: null,
  };
  createRuleSet(extensions, options).initialize(state);
  if (options.setupVariant === "quick") {
    for (const playerId of state.setupOrder) {
      const player = playerById(state, playerId);
      state.currentPlayer = playerId;
      const spots = legalVertices(state, playerId, true).map((vertexId) => ({ vertexId, score: state.board.vertices[vertexId].tiles.reduce((sum, tileId) => sum + pipValue(state.board.tiles[tileId].number), 0) })).sort((a, b) => b.score - a.score);
      const chosen = spots[Math.floor(Math.random() * Math.min(3, spots.length))];
      if (!chosen) throw new Error("The board ran out of legal setup spots.");
      placeSettlement(state, player, chosen.vertexId, true);
      state.lastSetupVertex = chosen.vertexId;
      const roads = legalRoads(state, playerId, chosen.vertexId);
      if (!roads.length) throw new Error("The board ran out of legal setup roads.");
      placeRoad(state, player, roads[Math.floor(Math.random() * roads.length)], true);
      state.setupIndex++;
    }
    state.phase = "main"; state.setupIndex = state.setupOrder.length; state.turn = 0; state.round = 0; state.currentPlayer = state.players[0].id;
    note(state, "Quick setup is complete. Roll to begin the game.", "system");
  }
  note(state, `A new table is ready for ${players.length} players.`, "system");
  return state;
}

export function createDiceDeck() {
  return [2, 3, 3, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6, 6, 7, 7, 7, 7, 7, 7, 8, 8, 8, 8, 8, 9, 9, 9, 9, 10, 10, 10, 11, 11, 12];
}

export function currentPlayer(state) { return playerById(state, state.currentPlayer); }
export function getStructure(state, vertexId) { return structureAt(state, vertexId); }
export function canPay(player, kind) { return !!player && hasResources(player, COSTS[kind] ?? {}); }

export function legalVertices(state, playerId, setup = false) {
  const player = playerById(state, playerId);
  if (!player) return [];
  if (!setup && player.pieces.settlements >= 5) return [];
  return state.board.vertices.filter((vertex) => {
    if (structureAt(state, vertex.id)) return false;
    if (vertex.edges.some((edgeId) => {
      const edge = state.board.edges[edgeId];
      const other = edge.a === vertex.id ? edge.b : edge.a;
      return !!structureAt(state, other);
    })) return false;
    if (setup) return true;
    return vertex.edges.some((edgeId) => player.roads.includes(edgeId));
  }).map((vertex) => vertex.id);
}

export function legalRoads(state, playerId, setupVertex = null) {
  const player = playerById(state, playerId);
  if (!player || player.pieces.roads >= 15) return [];
  return state.board.edges.filter((edge) => {
    if (roadAt(state, edge.id)) return false;
    if (setupVertex !== null) return edge.a === setupVertex || edge.b === setupVertex;
    const endpoints = [edge.a, edge.b];
    return endpoints.some((vertexId) => {
      const building = structureAt(state, vertexId);
      if (building) return building.playerId === playerId;
      return state.board.vertices[vertexId].edges.some((edgeId) => player.roads.includes(edgeId));
    });
  }).map((edge) => edge.id);
}

function recalculatePoints(state) {
  for (const player of state.players) player.points = player.structures.reduce((sum, item) => sum + (item.kind === "city" ? 2 : 1), 0) + player.development.filter((card) => card.type === "victory_point").length;
  if (state.awardHolders.road !== null) playerById(state, state.awardHolders.road).points += 2;
  if (state.awardHolders.army !== null) playerById(state, state.awardHolders.army).points += 2;
}

function roadLength(state, player) {
  const owned = new Set(player.roads);
  let best = 0;
  function walk(vertexId, used) {
    if (used.size > best) best = used.size;
    const building = structureAt(state, vertexId);
    if (building && building.playerId !== player.id) return;
    for (const edgeId of state.board.vertices[vertexId].edges) {
      if (!owned.has(edgeId) || used.has(edgeId)) continue;
      const edge = state.board.edges[edgeId];
      const next = edge.a === vertexId ? edge.b : edge.a;
      used.add(edgeId); walk(next, used); used.delete(edgeId);
    }
  }
  for (const edgeId of owned) { const edge = state.board.edges[edgeId]; walk(edge.a, new Set([edgeId])); walk(edge.b, new Set([edgeId])); }
  return best;
}

function updateAwards(state) {
  const roads = state.players.map((player) => ({ id: player.id, value: roadLength(state, player) })).sort((a, b) => b.value - a.value);
  const roadHolder = state.awardHolders.road;
  if (roads[0]?.value >= 5 && (roads.length === 1 || roads[0].value > roads[1].value)) state.awardHolders.road = roads[0].id;
  else if (roads[0]?.value >= 5 && roads[0].value === roads[1]?.value && roads.some((entry) => entry.id === roadHolder && entry.value === roads[0].value)) state.awardHolders.road = roadHolder;
  else if (roads[0]?.value < 5 || (roads[0]?.value === roads[1]?.value && !roads.some((entry) => entry.id === roadHolder && entry.value === roads[0].value))) state.awardHolders.road = null;
  const armies = state.players.map((player) => ({ id: player.id, value: player.playedKnights })).sort((a, b) => b.value - a.value);
  const armyHolder = state.awardHolders.army;
  if (armies[0]?.value >= 3 && (armies.length === 1 || armies[0].value > armies[1].value)) state.awardHolders.army = armies[0].id;
  else if (armies[0]?.value >= 3 && armies[0].value === armies[1]?.value && armies.some((entry) => entry.id === armyHolder && entry.value === armies[0].value)) state.awardHolders.army = armyHolder;
  else if (armies[0]?.value < 3 || (armies[0]?.value === armies[1]?.value && !armies.some((entry) => entry.id === armyHolder && entry.value === armies[0].value))) state.awardHolders.army = null;
  recalculatePoints(state);
}

function portRatio(state, player, resource) {
  let ratio = 4;
  for (const port of state.board.ports) {
    const edge = state.board.edges[port.edge];
    if ([edge.a, edge.b].some((vertexId) => player.structures.some((building) => building.vertex === vertexId))) {
      if (port.resource === resource) ratio = Math.min(ratio, 2);
      else if (!port.resource) ratio = Math.min(ratio, 3);
    }
  }
  return ratio;
}

function production(state, total) {
  const yielded = Object.fromEntries(state.players.map((player) => [player.id, blankResources()]));
  const shortages = new Set();
  for (const tile of state.board.tiles) {
    if (tile.number !== total || tile.id === state.board.robber || tile.terrain === "desert") continue;
    const resource = RESOURCE_FOR_TERRAIN[tile.terrain];
    for (const vertexId of tile.vertices) {
      const building = structureAt(state, vertexId);
      if (building) yielded[building.playerId][resource] += building.kind === "city" ? 2 : 1;
    }
  }
  for (const resource of Object.keys(blankResources())) {
    const wanted = Object.values(yielded).reduce((sum, wallet) => sum + wallet[resource], 0);
    const available = state.bank[resource] ?? 19;
    if (wanted > available) { shortages.add(resource); continue; }
    for (const player of state.players) player.resources[resource] += yielded[player.id][resource];
    state.bank[resource] = available - wanted;
  }
  const summary = state.players.filter((player) => Object.values(yielded[player.id]).some(Boolean)).map((player) => {
    const cards = Object.entries(yielded[player.id]).filter(([, count]) => count).map(([resource, count]) => `${count} ${resource}`).join(", ");
    return `${player.name} +${cards}`;
  });
  note(state, summary.length ? `Rolled ${total}: ${summary.join(" · ")}.` : `Rolled ${total}: no resources produced.`, "system");
  if (shortages.size) note(state, `The bank ran short on ${[...shortages].join(" and ")}; nobody received those cards.`, "warning");
}

function nextPlayer(state) {
  const previousPlayer = state.currentPlayer;
  const nextTurnPlayer = state.players[(state.players.findIndex((player) => player.id === state.currentPlayer) + 1) % state.players.length].id;
  state.turn++;
  state.round = Math.floor(state.turn / state.players.length);
  if (state.players.length > 4) {
    state.dice = null; state.usedDevelopment = false; state.freeRoads = 0;
    state.betweenNextPlayer = nextTurnPlayer;
    state.betweenBuildIndex = 0;
    state.betweenBuildUsed = [];
    state.betweenBuildMode = state.players.length > 6 ? "single" : "open";
    if (state.betweenBuildMode === "single") state.betweenBuildOrder = state.players.map((player) => player.id);
    else {
      const start = state.players.findIndex((player) => player.id === nextTurnPlayer);
      state.betweenBuildOrder = Array.from({ length: state.players.length }, (_, offset) => state.players[(start + offset) % state.players.length].id).filter((playerId) => playerId !== previousPlayer);
    }
    state.currentPlayer = state.betweenBuildOrder[0];
    state.phase = "between_build";
    state.dice = null;
    state.offers = state.offers.filter((offer) => offer.from !== previousPlayer);
    note(state, state.betweenBuildMode === "single" ? "7–8 seat table: each player may build one item between turns, or pass." : "Special building phase: players may spend resources before the next turn.", "system");
    return;
  }
  state.currentPlayer = nextTurnPlayer;
  state.phase = "main"; state.dice = null; state.usedDevelopment = false; state.freeRoads = 0;
  state.offers = state.offers.filter((offer) => offer.from !== previousPlayer);
  const player = currentPlayer(state);
  note(state, `${player.name}'s turn.`, "system");
}

function advanceBetweenBuild(state, playerId) {
  if (!state.betweenBuildUsed.includes(playerId)) state.betweenBuildUsed.push(playerId);
  state.betweenBuildIndex++;
  if (state.betweenBuildIndex >= state.betweenBuildOrder.length) {
    state.phase = "main";
    state.currentPlayer = state.betweenNextPlayer;
    state.dice = null; state.usedDevelopment = false; state.freeRoads = 0;
    note(state, `${state.players.find((player) => player.id === state.currentPlayer)?.name ?? "Next player"} may roll.`, "system");
  } else state.currentPlayer = state.betweenBuildOrder[state.betweenBuildIndex];
}

function endTurn(state) { nextPlayer(state); checkVictory(state); }

function checkVictory(state) {
  updateAwards(state);
  let winner;
  let winningPoints = 0;
  if (state.teams) {
    const teamScores = new Map();
    for (const player of state.players) teamScores.set(player.team, (teamScores.get(player.team) ?? 0) + player.points);
    const winningTeam = [...teamScores.entries()].find(([, points]) => points >= Number(state.settings.target || 10));
    if (winningTeam) { winner = state.players.find((player) => player.team === winningTeam[0]); winningPoints = winningTeam[1]; }
  } else {
    winner = state.players.find((player) => player.points >= Number(state.settings.target || 10));
    winningPoints = winner?.points ?? 0;
  }
  if (!winner) return;
  state.gameOver = { playerId: winner.id, team: winner.team, points: winningPoints };
  state.phase = "finished";
  note(state, state.teams ? `Team ${winner.team + 1} wins with ${winner.points} points!` : `${winner.name} wins with ${winner.points} points!`, "system");
}

function requireTurn(state, playerId) {
  if (state.gameOver) throw new Error("The game has ended.");
  if (state.currentPlayer !== playerId) throw new Error("It is not your turn.");
  return playerById(state, playerId);
}

function placeSettlement(state, player, vertexId, setup) {
  if (!legalVertices(state, player.id, setup).includes(vertexId)) throw new Error("That settlement spot is not legal.");
  if (player.pieces.settlements >= 5) throw new Error("You have used all five settlement pieces.");
  if (!setup) pay(state, player, COSTS.settlement);
  player.structures.push({ vertex: vertexId, kind: "settlement" });
  player.pieces.settlements++;
  if (setup && state.setupIndex >= state.players.length) {
    for (const tileId of state.board.vertices[vertexId].tiles) {
      const resource = RESOURCE_FOR_TERRAIN[state.board.tiles[tileId].terrain];
      if (resource && state.bank[resource] > 0) { player.resources[resource]++; state.bank[resource]--; }
    }
  }
  note(state, `${player.name} built a settlement.`, "build");
  updateAwards(state);
}

function placeRoad(state, player, edgeId, setup) {
  const settlement = setup ? state.lastSetupVertex : null;
  if (!legalRoads(state, player.id, settlement).includes(edgeId)) throw new Error("That road does not connect to your network.");
  if (player.pieces.roads >= 15) throw new Error("You have used all fifteen road pieces.");
  if (!setup && state.freeRoads <= 0) {
    if (!canPay(player, "road")) throw new Error("You need one lumber and one brick to build a road.");
    pay(state, player, COSTS.road);
  }
  player.roads.push(edgeId); player.pieces.roads++;
  if (state.freeRoads > 0) state.freeRoads--;
  note(state, `${player.name} built a road.`, "build"); updateAwards(state);
}

function discardCards(state, player, selection) {
  const total = Object.values(player.resources).reduce((sum, count) => sum + count, 0);
  if (total > state.settings.discardLimit) {
    const count = Math.floor(total / 2);
    const sum = Object.values(selection).reduce((a, b) => a + Number(b || 0), 0);
    if (sum !== count || Object.entries(selection).some(([resource, n]) => !RESOURCES.includes(resource) || !Number.isInteger(Number(n)) || Number(n) < 0 || Number(n) > player.resources[resource])) throw new Error(`Discard exactly ${count} cards.`);
    for (const [resource, n] of Object.entries(selection)) player.resources[resource] -= Number(n || 0);
    state.pendingDiscards = state.pendingDiscards.filter((entry) => entry.playerId !== player.id);
    note(state, `${player.name} discarded ${count} cards.`, "system");
  }
  if (!state.pendingDiscards.length) { state.phase = "move_robber"; state.currentPlayer = state.robberOwner; }
}

export function reduceGame(state, action) {
  const next = structuredClone(state);
  const playerId = action.playerId;
  const player = playerById(next, playerId);
  if (!player) throw new Error("That player is not at this table.");
  const ruleSet = createRuleSet(next.extensions, next.settings);
  const hookContext = { state: next, action, player };
  ruleSet.runHook("beforeAction", hookContext);
  ruleSet.runHook(`before:${action.type}`, hookContext);
  switch (action.type) {
    case "setup_settlement": {
      if (next.phase !== "setup_settlement" || next.currentPlayer !== playerId) throw new Error("It is not your setup placement.");
      placeSettlement(next, player, action.vertexId, true);
      next.lastSetupVertex = action.vertexId; next.phase = "setup_road";
      break;
    }
    case "setup_road": {
      if (next.phase !== "setup_road" || next.currentPlayer !== playerId) throw new Error("Choose a road beside your settlement.");
      placeRoad(next, player, action.edgeId, true);
      next.setupIndex++;
      if (next.setupIndex >= next.setupOrder.length) { next.phase = "main"; next.turn = 0; next.round = 0; next.currentPlayer = next.players[0].id; note(next, "Setup is complete. Roll to begin the game.", "system"); }
      else { next.currentPlayer = next.setupOrder[next.setupIndex]; next.phase = "setup_settlement"; }
      break;
    }
    case "roll": {
      requireTurn(next, playerId);
      if (next.phase !== "main" || next.dice !== null) throw new Error("You have already rolled this turn.");
      let total;
      if (next.settings.balancedDice) { if (!next.diceDeck.length) next.diceDeck = createDiceDeck(); const randomIndex = Math.floor(Math.random() * next.diceDeck.length); total = next.diceDeck.splice(randomIndex, 1)[0]; }
      else total = 2 + Math.floor(Math.random() * 6) + Math.floor(Math.random() * 6);
      if (next.settings.noEarlySevens && next.round < 2 && total === 7) {
        if (next.settings.balancedDice) {
          next.diceDeck.push(total);
          const choices = next.diceDeck.map((value, index) => ({ value, index })).filter((entry) => entry.value !== 7);
          const chosen = choices[Math.floor(Math.random() * choices.length)]; total = next.diceDeck.splice(chosen.index, 1)[0];
        } else { do { total = 2 + Math.floor(Math.random() * 6) + Math.floor(Math.random() * 6); } while (total === 7); }
      }
      next.dice = total; next.lastRoll = total; next.previousDice.push(total); next.previousDice = next.previousDice.slice(-8);
      if (total === 7) {
        next.pendingDiscards = next.players.filter((p) => Object.values(p.resources).reduce((a, b) => a + b, 0) > next.settings.discardLimit).map((p) => ({ playerId: p.id, count: Math.floor(Object.values(p.resources).reduce((a, b) => a + b, 0) / 2) }));
        next.robberOwner = playerId;
        if (next.pendingDiscards.length) { next.phase = "discard"; note(next, "A 7! Players with more than the discard limit must discard half their cards.", "warning"); }
        else { next.phase = "move_robber"; }
      } else production(next, total);
      break;
    }
    case "discard": {
      if (next.phase !== "discard" || !next.pendingDiscards.some((entry) => entry.playerId === playerId)) throw new Error("You do not need to discard now.");
      discardCards(next, player, action.cards ?? {});
      break;
    }
    case "move_robber": {
      if (next.phase !== "move_robber" || next.robberOwner !== playerId) throw new Error("Move the robber after the discards are complete.");
      if (action.tileId === next.board.robber) throw new Error("Move the robber to a different hex.");
      next.board.robber = action.tileId;
      let victims = [...new Set(next.board.tiles[action.tileId].vertices.map((vertexId) => structureAt(next, vertexId)?.playerId).filter((id) => id !== undefined && id !== playerId))];
      if (next.settings.friendlyRobber) victims = victims.filter((id) => Object.values(playerById(next, id).resources).reduce((a, b) => a + b, 0) > 0);
      const victim = action.victimId !== undefined ? victims.find((id) => id === action.victimId) : victims.sort((a, b) => Object.values(playerById(next, b).resources).reduce((x, y) => x + y, 0) - Object.values(playerById(next, a).resources).reduce((x, y) => x + y, 0))[0];
      if (victim !== undefined) {
        const target = playerById(next, victim); const cards = RESOURCES.flatMap((resource) => Array(target.resources[resource]).fill(resource));
        if (cards.length) { const stolen = cards[Math.floor(Math.random() * cards.length)]; target.resources[stolen]--; player.resources[stolen]++; note(next, `${player.name} moved the robber and took a card from ${target.name}.`, "warning"); }
      } else note(next, `${player.name} moved the robber.`, "system");
      next.phase = "main"; next.currentPlayer = playerId; next.dice = 7;
      break;
    }
    case "build_settlement": {
      requireTurn(next, playerId); if (next.phase !== "main" && next.phase !== "between_build") throw new Error("Finish the current table step before building.");
      if (next.phase === "main" && next.dice === null) throw new Error("Roll before building.");
      if (next.phase === "between_build" && next.betweenBuildUsed.includes(playerId)) throw new Error("You already built or passed in this between-turn phase.");
      if (!canPay(player, "settlement")) throw new Error("A settlement costs one lumber, brick, wool, and grain.");
      placeSettlement(next, player, action.vertexId, false); if (next.phase === "between_build" && next.betweenBuildMode === "single") advanceBetweenBuild(next, playerId); checkVictory(next); break;
    }
    case "build_city": {
      requireTurn(next, playerId); if (next.phase !== "main" && next.phase !== "between_build") throw new Error("Finish the current table step before building.");
      if (next.phase === "main" && next.dice === null) throw new Error("Roll before building.");
      if (next.phase === "between_build" && next.betweenBuildUsed.includes(playerId)) throw new Error("You already built or passed in this between-turn phase.");
      const existing = player.structures.find((building) => building.vertex === action.vertexId && building.kind === "settlement");
      if (!existing) throw new Error("A city upgrades one of your settlements.");
      if (player.pieces.cities >= 4) throw new Error("You have used all four city pieces.");
      if (!canPay(player, "city")) throw new Error("A city costs two grain and three ore.");
      pay(next, player, COSTS.city); existing.kind = "city"; player.pieces.cities++; player.pieces.settlements--; note(next, `${player.name} upgraded a settlement to a city.`, "build"); if (next.phase === "between_build" && next.betweenBuildMode === "single") advanceBetweenBuild(next, playerId); checkVictory(next); break;
    }
    case "build_road": {
      requireTurn(next, playerId); if (next.phase !== "main" && next.phase !== "between_build") throw new Error("Finish the current table step before building.");
      if (next.phase === "main" && next.dice === null) throw new Error("Roll before building.");
      if (next.phase === "between_build" && next.betweenBuildUsed.includes(playerId)) throw new Error("You already built or passed in this between-turn phase.");
      placeRoad(next, player, action.edgeId, false); if (next.phase === "between_build" && next.betweenBuildMode === "single") advanceBetweenBuild(next, playerId); checkVictory(next); break;
    }
    case "pass_between_build": {
      requireTurn(next, playerId); if (next.phase !== "between_build") throw new Error("There is no between-turn build phase right now.");
      if (next.betweenBuildUsed.includes(playerId)) throw new Error("You already passed in this between-turn phase.");
      note(next, `${player.name} passed on the between-turn build.`); advanceBetweenBuild(next, playerId); break;
    }
    case "bank_trade": {
      requireTurn(next, playerId); if (next.phase !== "main" || next.dice === null) throw new Error("Roll and finish the robber step before trading.");
      const ratio = Math.min(Number(next.settings.tradeRatio), portRatio(next, player, action.give));
      const amount = Number(action.amount ?? ratio);
      if (!Number.isInteger(amount) || amount < ratio || !RESOURCES.includes(action.give) || !RESOURCES.includes(action.get) || action.give === action.get) throw new Error("Choose a valid bank trade and the correct port ratio.");
      if (player.resources[action.give] < amount) throw new Error(`You need ${amount} ${action.give}.`);
      if (next.bank[action.get] < 1) throw new Error(`The bank has no ${action.get} cards to trade.`);
      player.resources[action.give] -= amount; player.resources[action.get]++; next.bank[action.give] += amount; next.bank[action.get]--; note(next, `${player.name} traded ${amount} ${action.give} for 1 ${action.get} with the bank.`, "trade"); break;
    }
    case "buy_development": {
      requireTurn(next, playerId); if (next.phase !== "main" || next.dice === null) throw new Error("Roll and finish the robber step before buying a card.");
      if (!next.devDeck.length) throw new Error("The development deck is empty.");
      if (!canPay(player, "development")) throw new Error("A development card costs one wool, grain, and ore.");
      pay(next, player, COSTS.development); const type = next.devDeck.pop(); player.development.push({ type, boughtTurn: next.turn }); note(next, `${player.name} bought a development card.`, "build"); checkVictory(next); break;
    }
    case "play_development": {
      requireTurn(next, playerId); if (next.phase !== "main" || next.dice === null) throw new Error("Roll and finish the robber step before playing a card.");
      if (next.usedDevelopment) throw new Error("You can play only one development card per turn.");
      const card = player.development.find((item) => item.type === action.card && item.boughtTurn < next.turn);
      if (!card || card.type === "victory_point") throw new Error("That development card is not available to play.");
      if (card.type === "knight") { player.development.splice(player.development.indexOf(card), 1); player.playedKnights++; next.phase = "move_robber"; next.robberOwner = playerId; next.dice = 7; next.usedDevelopment = true; note(next, `${player.name} played a Knight. Move the robber.`, "build"); updateAwards(next); }
      if (card.type === "monopoly") { const resource = action.resource; if (!RESOURCES.includes(resource)) throw new Error("Choose a resource for Monopoly."); let count = 0; for (const other of next.players) if (other.id !== playerId) { count += other.resources[resource]; other.resources[resource] = 0; } player.resources[resource] += count; player.development.splice(player.development.indexOf(card), 1); next.usedDevelopment = true; note(next, `${player.name} played Monopoly and collected ${count} ${resource}.`, "build"); }
      if (card.type === "year_of_plenty") { const picks = action.resources ?? []; if (picks.length !== 2 || picks.some((resource) => !RESOURCES.includes(resource))) throw new Error("Choose two resources."); if (picks.some((resource) => next.bank[resource] < 1)) throw new Error("The bank does not have those cards available."); for (const resource of picks) { player.resources[resource]++; next.bank[resource]--; } player.development.splice(player.development.indexOf(card), 1); next.usedDevelopment = true; note(next, `${player.name} played Year of Plenty.`, "build"); }
      if (card.type === "road_building") { player.development.splice(player.development.indexOf(card), 1); next.freeRoads = 2; next.usedDevelopment = true; note(next, `${player.name} played Road Building. Place up to two free roads.`, "build"); }
      break;
    }
    case "offer_trade": {
      requireTurn(next, playerId); if (next.phase !== "main" || next.dice === null) throw new Error("Roll and finish the robber step before trading.");
      const targetId = Number(action.targetId); const target = playerById(next, targetId);
      if (!target || target.id === playerId) throw new Error("Choose another player for the offer.");
      if (!RESOURCES.includes(action.give) || !RESOURCES.includes(action.get) || action.give === action.get || !Number.isInteger(Number(action.giveCount)) || !Number.isInteger(Number(action.getCount)) || Number(action.giveCount) < 1 || Number(action.getCount) < 1) throw new Error("Choose a valid trade offer.");
      if (player.resources[action.give] < Number(action.giveCount)) throw new Error("You don't have enough cards to offer that trade.");
      next.offers.push({ id: Date.now(), from: playerId, to: targetId, give: action.give, giveCount: Number(action.giveCount), get: action.get, getCount: Number(action.getCount) });
      note(next, `${player.name} offered ${target.name} a trade.`, "trade"); break;
    }
    case "respond_trade": {
      const offer = next.offers.find((entry) => entry.id === action.offerId && entry.to === playerId);
      if (!offer) throw new Error("That trade offer has expired.");
      next.offers = next.offers.filter((entry) => entry.id !== action.offerId);
      if (action.accept) {
        const source = playerById(next, offer.from);
        if (source.resources[offer.give] < offer.giveCount || player.resources[offer.get] < offer.getCount) throw new Error("One of the players no longer has those cards.");
        source.resources[offer.give] -= offer.giveCount; player.resources[offer.give] += offer.giveCount;
        player.resources[offer.get] -= offer.getCount; source.resources[offer.get] += offer.getCount;
        note(next, `${source.name} and ${player.name} made a trade.`, "trade");
      } else note(next, `${player.name} declined a trade.`, "system");
      break;
    }
    case "end_turn": {
      requireTurn(next, playerId); if (next.phase !== "main" || next.dice === null) throw new Error("Resolve the current table step before ending your turn.");
      endTurn(next); break;
    }
    case "chat": {
      const text = String(action.text ?? "").trim().slice(0, 240);
      if (!text) throw new Error("Type a message first.");
      next.messages.unshift({ playerId, team: action.teamOnly && player.team !== null ? player.team : null, text, at: Date.now() }); next.messages = next.messages.slice(0, 40); break;
    }
    default: throw new Error(`Unknown game action: ${action.type}`);
  }
  ruleSet.runHook(`after:${action.type}`, hookContext);
  ruleSet.runHook("afterAction", hookContext);
  return next;
}

export function getPlayerSummary(state, playerId) {
  const player = playerById(state, playerId);
  if (!player) return null;
  return { ...player, cardCount: Object.values(player.resources).reduce((a, b) => a + b, 0), roadLength: roadLength(state, player), victoryCards: player.development.filter((card) => card.type === "victory_point").length };
}
