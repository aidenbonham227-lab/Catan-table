import { createBoard, createBarbarianAttackMap, createExplorersPiratesMap, createSeafarersMap, RESOURCE_FOR_TERRAIN, RESOURCE_LABELS, shuffle } from "./board.js?v=20261210i";
import { createRuleSet } from "./rules.js?v=20261212c";
import { initializeMerchantTrains, isMerchantTrains, legalWagonPlacements, wagonBonusPointsAtVertex, wagonOnRoadCount } from "./scenarios/merchant-trains.js?v=20261210f";

export const COLORS = ["#e87955", "#4aa9a1", "#d7ae4f", "#9278cc", "#5681bc", "#d26c94", "#a4b85d", "#cb7a3a"];
export const RESOURCES = ["wood", "brick", "sheep", "wheat", "ore"];
export const COMMODITIES = ["paper", "cloth", "coin"];
export const CARD_TYPES = [...RESOURCES, ...COMMODITIES];
export const COSTS = { road: { wood: 1, brick: 1 }, bridge: { wood: 1, brick: 2 }, ship: { wood: 1, sheep: 1 }, settlement: { wood: 1, brick: 1, sheep: 1, wheat: 1 }, harbor: { wheat: 2, ore: 2 }, crew: { sheep: 1, ore: 1 }, city: { wheat: 2, ore: 3 }, development: { sheep: 1, wheat: 1, ore: 1 }, knight: { sheep: 1, ore: 1 }, activate_knight: { wheat: 1 } };
export const RESOURCE_GLYPHS = { wood: "♣", brick: "▰", sheep: "❋", wheat: "✳", ore: "◆" };
export const CARD_NAMES = { knight: "Knight", victory_point: "Victory point", monopoly: "Monopoly", year_of_plenty: "Year of plenty", road_building: "Road building" };
const DEVELOPMENT_DECK = [...Array(14).fill("knight"), ...Array(5).fill("victory_point"), ...Array(2).fill("monopoly"), ...Array(2).fill("year_of_plenty"), ...Array(2).fill("road_building")];
const DEFAULT_SETTINGS = { target: 10, friendlyRobber: false, balancedDice: false, noEarlySevens: false, discardLimit: 7, tradeRatio: 4, turnTimer: 0, botDifficulty: "normal", setupVariant: "standard" };
const WONDER_DEFINITIONS = [
  { id: "grand_castle", name: "Grand Castle", requirement: "1 city and 6+ VP", cost: { brick: 1, wheat: 1, ore: 3 } },
  { id: "great_bridge", name: "Great Bridge", requirement: "A building at a Great Bridge marker", cost: { wood: 3, wheat: 1, sheep: 1 } },
  { id: "great_wall", name: "Great Wall", requirement: "A building at a Great Wall marker", cost: { brick: 3, wheat: 1, wood: 1 } },
  { id: "grand_monument", name: "Grand Monument", requirement: "A city at a port and a 5+ segment route", cost: { wheat: 3, ore: 2 } },
  { id: "grand_theater", name: "Grand Theater", requirement: "2 cities", cost: { sheep: 3, brick: 1, wood: 1 } },
];
const PROGRESS_DECKS = {
  science: ["alchemy", "alchemy", "crane", "crane", "engineering", "invention", "invention", "irrigation", "irrigation", "medicine", "medicine", "mining", "mining", "road_building", "road_building", "smithing", "smithing", "printing"],
  trade: ["commercial_harbor", "commercial_harbor", "guild_dues", "guild_dues", ...Array(6).fill("merchant"), "merchant_fleet", "merchant_fleet", ...Array(4).fill("resource_monopoly"), "trade_monopoly", "trade_monopoly"],
  politics: ["diplomacy", "diplomacy", "encouragement", "encouragement", ...Array(3).fill("espionage"), "intrigue", "intrigue", "sabotage", "sabotage", "taxation", "taxation", "treason", "treason", "constitution", "wedding", "wedding"],
};
const FISH_GROUND_NUMBERS = [4, 5, 6, 8, 9, 10];
const IMPROVEMENT_COMMODITY = { science: "paper", trade: "cloth", politics: "coin" };
function randomIndex(state, length) {
  if (length <= 1) return 0;
  state.rngState = (Math.imul(state.rngState >>> 0, 1664525) + 1013904223) >>> 0;
  return Math.floor((state.rngState / 0x100000000) * length);
}

function blankResources() { return Object.fromEntries(RESOURCES.map((resource) => [resource, 0])); }
function blankCommodities() { return Object.fromEntries(COMMODITIES.map((commodity) => [commodity, 0])); }
function emptyEpCargo() { return { settler: false, crews: 0, fish: 0, spices: 0, spiceSources: [] }; }
function hasEpCargo(cargo = {}) { return Boolean(cargo.settler || cargo.crews || cargo.fish || cargo.spices); }
function canFitEpCargo(cargo = {}, kind) {
  const large = Number(Boolean(cargo.settler)) + Number((cargo.fish ?? 0) > 0);
  const small = (cargo.crews ?? 0) + (cargo.spices ?? 0);
  if (["settler", "fish"].includes(kind)) return large === 0 && small === 0;
  return large === 0 && small < 2;
}
function moveEpCargoPiece(from, to, kind) {
  if (kind === "settler") { from.settler = false; to.settler = true; }
  else if (kind === "crew") { from.crews--; to.crews = (to.crews ?? 0) + 1; }
  else if (kind === "fish") { from.fish--; to.fish = (to.fish ?? 0) + 1; }
  else if (kind === "spices") {
    from.spices--; to.spices = (to.spices ?? 0) + 1;
    to.spiceSources ??= []; from.spiceSources ??= [];
    to.spiceSources.push(from.spiceSources.shift() ?? null);
  }
}
function makePlayer(id, name, { bot = false, difficulty = "normal", team = null } = {}) {
  return { id, name, color: COLORS[id], resources: blankResources(), commodities: blankCommodities(), cloth: 0, coins: 0, coinsUsedThisTurn: 0, bridges: [], fishTokens: [], fishReplacementAvailable: false, fishReplacementTurn: null, fishExchangeUsedTurn: null, oldBoot: false, builtThisActionPhase: false, pieces: { roads: 0, bridges: 0, ships: 0, settlements: 0, harbors: 0, settlers: 2, cities: 0, knights: 6, cityWalls: 0 }, structures: [], roads: [], ships: [], shipMoveTurn: null, knights: [], development: [], progressCards: [], progressTracks: { science: 0, trade: 0, politics: 0 }, playedKnights: 0, scenarioVP: 0, discoveredIslands: [], wonder: null, points: 0, bot, difficulty, team };
}
const note = (state, text, type = "normal") => { state.log.unshift({ text, type, at: Date.now() }); state.log = state.log.slice(0, 36); };
const playerById = (state, id) => state.players.find((player) => player.id === id);
const structureAt = (state, vertexId) => state.players.flatMap((player) => player.structures.map((building) => ({ ...building, playerId: player.id }))).find((building) => building.vertex === vertexId);
const roadAt = (state, edgeId) => state.players.find((player) => player.roads.includes(edgeId) || (player.bridges ?? []).includes(edgeId));
const hasResources = (player, cost) => Object.entries(cost).every(([resource, count]) => player.resources[resource] >= count);
function pay(state, player, cost) { for (const [resource, count] of Object.entries(cost)) { player.resources[resource] -= count; state.bank[resource] += count; } }
function pipValue(number) { return number ? 6 - Math.abs(7 - number) : 0; }

function isClothForCatan(state) { return state.extensions.includes("seafarers") && state.settings.seafarersScenario === "cloth_for_catan"; }
function isWondersOfCatan(state) { return state.extensions.includes("seafarers") && state.settings.seafarersScenario === "wonders_of_catan"; }
function isFishermen(state) { return state.extensions.includes("traders_barbarians") && state.expansions.traders_barbarians?.scenario === "fishermen"; }
function isRivers(state) { return state.extensions.includes("traders_barbarians") && state.expansions.traders_barbarians?.scenario === "rivers"; }
function isCaravans(state) { return state.extensions.includes("traders_barbarians") && state.expansions.traders_barbarians?.scenario === "caravans"; }
function isBarbarianAttack(state) { return state.extensions.includes("traders_barbarians") && state.expansions.traders_barbarians?.scenario === "barbarian_attack"; }
function isExplorersPirates(state) { return state.extensions.includes("explorers_pirates"); }
function epMission(state) { return state.expansions.explorers_pirates?.mission ?? "land_ho"; }
function epHasLairs(state) { return ["pirate_lairs", "fish_for_catan", "spices_for_catan", "explorers_pirates"].includes(epMission(state)); }
function epHasFish(state) { return ["fish_for_catan", "spices_for_catan", "explorers_pirates"].includes(epMission(state)); }
function epHasSpices(state) { return ["spices_for_catan", "explorers_pirates"].includes(epMission(state)); }
function epAbilityCount(state, playerId, ability) {
  return state.board.tiles.filter((tile) => tile.feature === "spice_farm" && tile.missionAbility === ability && tile.spiceCrewOwners?.includes(playerId)).length;
}
function gainExplorerGold(state, player, amount) {
  const paid = Math.min(Math.max(0, amount), Math.max(0, state.coinBank ?? 0));
  player.coins = (player.coins ?? 0) + paid;
  state.coinBank = Math.max(0, (state.coinBank ?? 0) - paid);
  return paid;
}
export function legalExplorerPirateTiles(state, playerId = state.currentPlayer) {
  if (!isExplorersPirates(state) || !epHasLairs(state)) return [];
  const home = new Set(state.board.tiles.filter((tile) => tile.homeIsland).map((tile) => tile.id));
  const mayReplaceExisting = state.expansions.explorers_pirates?.piratePlayerId !== playerId;
  const sea = state.board.tiles.filter((tile) => tile.terrain === "sea" && tile.feature !== "council" && (tile.id !== state.board.pirate || mayReplaceExisting));
  const safe = sea.filter((tile) => !tile.edges.some((edgeId) => state.board.edges[edgeId].tiles.some((otherId) => otherId !== tile.id && home.has(otherId))));
  return safe.map((tile) => tile.id);
}
export function legalExplorerPirateBattleShips(state, playerId) {
  const expansion = state.expansions.explorers_pirates;
  if (!isExplorersPirates(state) || !epHasLairs(state) || state.phase !== "movement" || state.board.pirate == null || expansion.piratePlayerId === playerId) return [];
  const pirateTile = state.board.tiles[state.board.pirate];
  return (playerById(state, playerId)?.ships ?? []).filter((ship) => ship.movedTurn !== state.turn && ship.pirateAttemptTurn !== state.turn && state.board.edges[ship.edge]?.tiles.includes(pirateTile.id));
}
function advanceExplorerMission(state, player, mission = "pirateLairs") {
  const expansion = state.expansions.explorers_pirates;
  player.epMissionProgress ??= { pirateLairs: 0, fish: 0, spices: 0 };
  player.epMissionProgress[mission] = (player.epMissionProgress[mission] ?? 0) + 1;
  player.scenarioVP = (player.scenarioVP ?? 0) + 1;
  expansion.missionBonusHolders ??= {};
  const holderId = expansion.missionBonusHolders[mission];
  if (holderId == null || player.epMissionProgress[mission] > (playerById(state, holderId)?.epMissionProgress?.[mission] ?? 0)) expansion.missionBonusHolders[mission] = player.id;
}
function resolveExplorerLairs(state, player) {
  const expansion = state.expansions.explorers_pirates;
  for (const tileId of expansion.pendingLairTiles ?? []) {
    const lair = expansion.pirateLairs[tileId];
    if (!lair || lair.captured || lair.crews.length < 3) continue;
    const involved = [...new Set(lair.crews.map((entry) => entry.playerId))];
    for (const playerId of involved) {
      const participant = playerById(state, playerId);
      gainExplorerGold(state, participant, 2);
      advanceExplorerMission(state, participant);
      note(state, `${participant.name} helped capture a pirate lair, gained 2 gold, and advanced the Pirate Lairs mission.`, "build");
    }
    let heroes = involved.map((playerId) => {
      const participant = playerById(state, playerId);
      const crewCount = lair.crews.filter((entry) => entry.playerId === playerId).length;
      return { participant, crewCount, total: crewCount + randomIndex(state, 6) + 1 };
    });
    while (heroes.length > 1) {
      const best = Math.max(...heroes.map((entry) => entry.total));
      heroes = heroes.filter((entry) => entry.total === best);
      if (heroes.length > 1) {
        const mostCrews = Math.max(...heroes.map((entry) => entry.crewCount));
        heroes = heroes.filter((entry) => entry.crewCount === mostCrews);
        if (heroes.length > 1) heroes = heroes.map((entry) => ({ ...entry, total: randomIndex(state, 6) + 1 }));
      }
    }
    const hero = heroes[0].participant;
    advanceExplorerMission(state, hero);
    const returned = lair.crews.find((entry) => entry.playerId === hero.id);
    if (returned) { lair.crews.splice(lair.crews.indexOf(returned), 1); hero.crewSupply = (hero.crewSupply ?? 0) + 1; }
    lair.captured = true;
    const tile = state.board.tiles[tileId];
    tile.number = lair.number;
    note(state, `${hero.name} won the pirate lair battle, advanced the mission again, and revealed the gold field's number.`, "build");
  }
  expansion.pendingLairTiles = [];
  recalculatePoints(state);
}
function isBuildingConquered(state, building) {
  const tiles = state.board.vertices[building.vertex]?.tiles.map((tileId) => state.board.tiles[tileId]).filter((tile) => tile.terrain !== "sea") ?? [];
  return isBarbarianAttack(state) && tiles.length > 0 && tiles.every((tile) => tile.conquered);
}
function blockedByUncapturedLair(state, tileId) {
  const tile = state.board.tiles[tileId];
  const lair = state.expansions.explorers_pirates?.pirateLairs?.[tileId];
  return isExplorersPirates(state) && epHasLairs(state) && tile?.feature === "lair" && lair && !lair.captured;
}
function blockedByUnvisitedSpice(state, playerId, tileId) {
  const tile = state.board.tiles[tileId];
  return epHasSpices(state) && tile?.feature === "spice_farm" && !tile.spiceCrewOwners?.includes(playerId);
}
function refreshConqueredTiles(state) {
  for (const tile of state.board.tiles) if (isBarbarianAttack(state) && Number.isInteger(tile.barbarianCount)) tile.conquered = tile.barbarianCount >= 3;
}
function gainBarbarianGold(state, player, amount) {
  const paid = Math.min(Math.max(0, amount), Math.max(0, state.coinBank ?? 0));
  player.coins = (player.coins ?? 0) + paid;
  state.coinBank = Math.max(0, (state.coinBank ?? 0) - paid);
  return paid;
}
function startWagonVote(state, activePlayerId) {
  const scenario = state.expansions.traders_barbarians.merchantTrains;
  const activeIndex = state.players.findIndex((player) => player.id === activePlayerId);
  const order = Array.from({ length: state.players.length }, (_, offset) => state.players[(activeIndex + offset) % state.players.length].id);
  scenario.pendingVote = { activePlayerId, order, index: 0, votes: [], legalEdges: legalWagonPlacements(state) };
  if (!scenario.pendingVote.legalEdges.length) {
    scenario.pendingVote = null;
    scenario.wagonSupply = 0;
    note(state, "No legal place remains for a wagon; the train supply is closed.", "system");
    endTurn(state);
    return;
  }
  state.phase = "wagon_vote";
  state.currentPlayer = order[0];
  note(state, `${state.players[activeIndex].name} earned a wagon. Players vote on where it joins the trains.`, "system");
}

function finishWagonVote(state) {
  const scenario = state.expansions.traders_barbarians.merchantTrains;
  const vote = scenario.pendingVote;
  const totalVotes = vote.votes.reduce((sum, entry) => sum + entry.wool + entry.wheat, 0);
  const byPlayer = [...vote.votes].sort((a, b) => (b.wool + b.wheat) - (a.wool + a.wheat));
  const byLocation = new Map();
  for (const entry of vote.votes) byLocation.set(entry.edgeId, (byLocation.get(entry.edgeId) ?? 0) + entry.wool + entry.wheat);
  const locations = [...byLocation.entries()].sort((a, b) => b[1] - a[1]);
  const majority = byPlayer[0] && byPlayer[0].wool + byPlayer[0].wheat > totalVotes / 2 ? byPlayer[0] : null;
  let edgeId;
  if (majority) edgeId = majority.edgeId;
  else if (locations[0]?.[1] > (locations[1]?.[1] ?? 0)) edgeId = locations[0][0];
  else if (byPlayer[0] && (byPlayer[0].wool + byPlayer[0].wheat) > (byPlayer[1] ? byPlayer[1].wool + byPlayer[1].wheat : 0)) edgeId = byPlayer[0].edgeId;
  else edgeId = vote.votes.find((entry) => entry.playerId === vote.activePlayerId)?.edgeId ?? vote.legalEdges[0];

  if (!legalWagonPlacements(state).includes(edgeId)) edgeId = legalWagonPlacements(state)[0];
  if (edgeId !== undefined) {
    scenario.wagons.push({ id: scenario.wagons.length, edgeId, playerId: vote.activePlayerId });
    scenario.wagonSupply--;
    note(state, `A wagon joined the merchant train on road ${edgeId + 1}.`, "build");
  }
  scenario.pendingVote = null;
  state.currentPlayer = vote.activePlayerId;
  updateAwards(state);
  checkVictory(state);
  if (!state.gameOver) endTurn(state);
}
function rollScenarioDice(state) { return 2 + randomIndex(state, 6) + randomIndex(state, 6); }
function runCoastalBarbarianAttack(state) {
  if (!isBarbarianAttack(state)) return;
  const rolled = new Set();
  for (let attempt = 0; attempt < 3 && state.expansions.traders_barbarians.barbarianSupply > 0; attempt++) {
    let total = rollScenarioDice(state);
    while (total === 7 || rolled.has(total)) total = rollScenarioDice(state);
    rolled.add(total);
    const tile = state.board.tiles.find((entry) => entry.number === total && state.board.coastalOrder.includes(entry.id));
    if (!tile || tile.conquered) continue;
    if (tile.barbarianCount < 3) {
      tile.barbarianCount++;
      state.expansions.traders_barbarians.barbarianSupply--;
      if (tile.barbarianCount === 3) tile.conquered = true;
    }
  }
  refreshConqueredTiles(state);
  note(state, "The coastal barbarians attacked after the building was placed.", "warning");
  recalculatePoints(state);
}
function barbarianEdgeGroup(state, edgeId) {
  for (const [group, edges] of (state.board.castleEdgeGroups ?? []).entries()) if (edges.includes(edgeId)) return group;
  const edge = state.board.edges[edgeId]; const a = state.board.vertices[edge.a]; const b = state.board.vertices[edge.b];
  const degrees = ((Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI) % 180 + 180) % 180;
  return Math.round(degrees / 60) % 3;
}
function distributeBarbarianPrisoners(state, tileId, participants, count) {
  const expansion = state.expansions.traders_barbarians;
  if (!participants.length || !count) return;
  if (participants.length === 1) { participants[0].prisoners += count; return; }
  if (count >= participants.length) {
    participants.forEach((player) => { player.prisoners++; });
    count -= participants.length;
    if (count > 0) {
      const most = Math.max(...participants.map((player) => player.barbarianKnights.filter((knight) => state.board.tiles[tileId].edges.includes(knight.edge)).length));
      const leaders = participants.filter((player) => player.barbarianKnights.filter((knight) => state.board.tiles[tileId].edges.includes(knight.edge)).length === most);
      let winner = leaders[0];
      if (leaders.length > 1) {
        let tied = leaders;
        while (tied.length > 1) {
          const rolls = tied.map((player) => ({ player, roll: rollScenarioDice(state) }));
          const best = Math.max(...rolls.map((entry) => entry.roll));
          tied = rolls.filter((entry) => entry.roll === best).map((entry) => entry.player);
        }
        winner = tied[0];
        leaders.filter((player) => player.id !== winner.id).forEach((player) => gainBarbarianGold(state, player, 3));
      }
      winner.prisoners += count;
    }
    return;
  }
  let remaining = count;
  const rankings = [];
  while (rankings.length < participants.length) {
    const rolls = participants.filter((player) => !rankings.some((entry) => entry.id === player.id)).map((player) => ({ player, roll: rollScenarioDice(state) }));
    const high = Math.max(...rolls.map((entry) => entry.roll));
    const leaders = rolls.filter((entry) => entry.roll === high);
    if (leaders.length > 1) continue;
    rankings.push(leaders[0].player);
  }
  for (const player of rankings) {
    if (remaining > 0) { player.prisoners++; remaining--; }
    else gainBarbarianGold(state, player, 3);
  }
}
function resolveBarbarianBattles(state) {
  if (!isBarbarianAttack(state)) return;
  for (const tileId of state.board.coastalOrder ?? []) {
    const tile = state.board.tiles[tileId];
    if (!tile?.barbarianCount) continue;
    const involved = state.players.map((player) => ({ player, knights: player.barbarianKnights.filter((knight) => tile.edges.includes(knight.edge)) }))
      .filter((entry) => entry.knights.length).map((entry) => ({ ...entry.player, knights: entry.knights.length, ref: entry.player }));
    const totalKnights = involved.reduce((sum, entry) => sum + entry.knights, 0);
    if (totalKnights <= tile.barbarianCount) continue;
    const captured = tile.barbarianCount;
    distributeBarbarianPrisoners(state, tileId, involved.map((entry) => entry.ref), captured);
    tile.barbarianCount = 0;
    refreshConqueredTiles(state);
    const die = 1 + randomIndex(state, 6);
    const lostGroup = die === 1 || die === 6 ? 0 : die === 2 || die === 5 ? 1 : 2;
    for (const entry of involved) for (const knight of [...entry.ref.barbarianKnights]) {
      if (!tile.edges.includes(knight.edge) || barbarianEdgeGroup(state, knight.edge) !== lostGroup) continue;
      entry.ref.barbarianKnights.splice(entry.ref.barbarianKnights.indexOf(knight), 1);
      entry.ref.pieces.knights++;
      gainBarbarianGold(state, entry.ref, 3);
    }
    note(state, `${captured} barbarian${captured === 1 ? " was" : "s were"} captured at hex ${tileId + 1}; the coastal hex is liberated.`, "build");
  }
  recalculatePoints(state);
}

function reshuffleBarbarianCards(state) {
  const expansion = state.expansions.traders_barbarians;
  if (!state.devDeck.length && expansion.cardDiscard.length) state.devDeck = shuffle(expansion.cardDiscard.splice(0));
}

function playBarbarianCard(state, player, action) {
  const expansion = state.expansions.traders_barbarians;
  const card = state.pendingBarbarianCard;
  if (!isBarbarianAttack(state) || state.phase !== "barbarian_card" || state.pendingBarbarianCard?.playerId !== player.id) throw new Error("Choose the effect of the development card you just bought.");
  const finish = () => { expansion.cardDiscard.push(card.type); state.pendingBarbarianCard = null; state.phase = "main"; };
  if (card.type === "capture") {
    const tile = state.board.tiles[Number(action.tileId)];
    if (!tile || !state.board.coastalOrder.includes(tile.id) || tile.barbarianCount <= 0) throw new Error("Capture must remove one barbarian from a coastal hex that has one.");
    tile.barbarianCount--; player.prisoners++;
    refreshConqueredTiles(state); finish(); note(state, `${player.name} captured a barbarian and took it prisoner.`, "build");
  } else if (card.type === "knighthood" || card.type === "swift_knight") {
    if (player.pieces.knights <= 0) {
      if (action.skip !== true && action.skip !== "true") throw new Error("You have no knights in your supply. Discard this card without effect to continue.");
      finish(); note(state, `${player.name} had no knight in supply, so ${card.type.replaceAll("_", " ")} was discarded without effect.`, "system");
      recalculatePoints(state); checkVictory(state); return;
    }
    if (action.skip === true || action.skip === "true") throw new Error("Discard this card without effect only when you have no knights in supply.");
    const edgeId = Number(action.edgeId); const edge = state.board.edges[edgeId];
    if (!edge || state.players.some((entry) => entry.barbarianKnights.some((knight) => knight.edge === edgeId))) throw new Error("Choose an edge without a knight.");
    if (card.type === "knighthood" && !state.board.tiles[state.board.castleHexId].edges.includes(edgeId)) throw new Error("Knighthood places a knight on an empty castle edge.");
    player.barbarianKnights.push({ edge: edgeId, movedTurn: -1 }); player.pieces.knights--; finish();
    note(state, `${player.name} placed a knight with ${card.type === "knighthood" ? "Knighthood" : "Swift Knight"}.`, "build");
  } else if (card.type === "treason") {
    const sources = (action.sourceTileIds ?? []).map(Number); const destinations = (action.destinationTileIds ?? []).map(Number);
    const coastal = state.board.coastalOrder.map((id) => state.board.tiles[id]);
    const usableTiles = coastal.filter((tile) => !tile.conquered && tile.barbarianCount < 3);
    const canStillPlay = usableTiles.some((first, index) => usableTiles.slice(index + 1).some((second) => {
      const sourceCount = coastal.filter((tile) => tile.id !== first.id && tile.id !== second.id && tile.barbarianCount > 0).length;
      return sourceCount >= 2 || expansion.barbarianSupply > 0;
    }));
    if (action.skip === true || action.skip === "true") {
      if (canStillPlay) throw new Error("Treason can still be played. Choose two unconquered destinations and two different sources.");
      finish(); note(state, `${player.name} had no legal Treason targets, so the card was discarded without effect.`, "system");
      recalculatePoints(state); checkVictory(state); return;
    }
    if (sources.length !== 2 || destinations.length !== 2 || new Set(sources).size !== 2 || new Set(destinations).size !== 2) throw new Error("Treason moves barbarians from two different coastal hexes to two different destinations.");
    const validCoast = (id) => state.board.coastalOrder.includes(id) && !state.board.tiles[id].conquered;
    const sourceSet = new Set(sources);
    if (sources.some((id) => !state.board.coastalOrder.includes(id)) || destinations.some((id) => !validCoast(id) || sourceSet.has(id))) throw new Error("Choose two coastal sources and two different unconquered destination hexes that are not either source.");
    for (const [index, sourceId] of sources.entries()) {
      const source = state.board.tiles[sourceId]; const destination = state.board.tiles[destinations[index]];
      if (source.barbarianCount > 0) source.barbarianCount--;
      else if (expansion.barbarianSupply > 0) expansion.barbarianSupply--;
      else throw new Error("There are not enough barbarians on the board or in supply.");
      destination.barbarianCount++;
    }
    gainBarbarianGold(state, player, 2); refreshConqueredTiles(state); finish();
    note(state, `${player.name} played Treason, moving barbarians and taking 2 gold.`, "build");
  } else throw new Error("That Barbarian Attack card is unknown.");
  recalculatePoints(state); checkVictory(state);
}
function initializeFishermen(state) {
  if (!isFishermen(state)) return;
  const board = state.board;
  const centerX = board.vertices.reduce((sum, vertex) => sum + vertex.x, 0) / board.vertices.length;
  const centerY = board.vertices.reduce((sum, vertex) => sum + vertex.y, 0) / board.vertices.length;
  const center = board.tiles.filter((tile) => tile.terrain !== "sea").sort((a, b) => Math.hypot(a.x-centerX, a.y-centerY) - Math.hypot(b.x-centerX, b.y-centerY))[0];
  if (!center) return;
  const desert = board.tiles.find((tile) => tile.terrain === "desert" && tile.id !== center.id);
  if (desert) { [center.terrain, desert.terrain] = [desert.terrain, center.terrain]; [center.number, desert.number] = [desert.number, center.number]; }
  center.terrain = "lake"; center.number = null; center.fishNumbers = [2, 3, 11, 12];
  board.robber = null;
  const coastline = board.vertices.filter((vertex) => vertex.tiles.some((id) => board.tiles[id].terrain !== "sea") && vertex.edges.some((id) => board.edges[id].tiles.length === 1))
    .sort((a,b) => Math.atan2(a.y-centerY,a.x-centerX) - Math.atan2(b.y-centerY,b.x-centerX));
  board.fishingGrounds = FISH_GROUND_NUMBERS.map((number, index) => {
    const start = Math.floor(index * coastline.length / FISH_GROUND_NUMBERS.length);
    return { id: index, number, vertices: [0,1,2].map((step) => coastline[(start + step) % coastline.length]?.id).filter((id) => id !== undefined) };
  });
  state.fishDeck = [...Array(11).fill(1), ...Array(10).fill(2), ...Array(8).fill(3), "old_boot"];
  for (let index = state.fishDeck.length - 1; index > 0; index--) { const swap = randomIndex(state, index + 1); [state.fishDeck[index], state.fishDeck[swap]] = [state.fishDeck[swap], state.fishDeck[index]]; }
  state.fishDiscard = [];
  state.expansions.traders_barbarians.fishingGrounds = board.fishingGrounds;
}

function updateRiverWealth(state) {
  if (!isRivers(state)) return;
  const coins = state.players.map((player) => player.coins ?? 0);
  const most = Math.max(...coins); const least = Math.min(...coins);
  const leaders = state.players.filter((player) => player.coins === most);
  state.expansions.traders_barbarians.wealthiestId = most > least && leaders.length === 1 ? leaders[0].id : null;
  state.expansions.traders_barbarians.poorIds = state.players.filter((player) => player.coins === least).map((player) => player.id);
  recalculatePoints(state);
}

function addRiverCoins(state, player, count) {
  if (!isRivers(state) || count <= 0) return;
  const added = Math.min(count, state.coinBank ?? count);
  player.coins = (player.coins ?? 0) + added;
  state.coinBank = Math.max(0, (state.coinBank ?? 0) - added);
  updateRiverWealth(state);
}

function initializeRivers(state) {
  if (!isRivers(state)) return;
  const board = state.board;
  const centerX = board.vertices.reduce((sum, vertex) => sum + vertex.x, 0) / board.vertices.length;
  const centerY = board.vertices.reduce((sum, vertex) => sum + vertex.y, 0) / board.vertices.length;
  const landTiles = board.tiles.filter((tile) => tile.terrain !== "sea");
  const swampCount = state.players.length > 6 ? 4 : state.players.length > 4 ? 3 : 2;
  const swamps = landTiles.filter((tile) => tile.terrain === "desert").slice(0, swampCount);
  while (swamps.length < swampCount) {
    const next = landTiles.filter((tile) => !swamps.includes(tile)).sort((a, b) => {
      const distance = (tile) => Math.min(...swamps.map((swamp) => Math.hypot(tile.x - swamp.x, tile.y - swamp.y)));
      return distance(b) - distance(a);
    })[0];
    if (!next) break;
    swamps.push(next);
  }
  const numberPool = landTiles.map((tile) => tile.number).filter((number) => number && (state.players.length > 4 || number !== 2));
  for (const tile of swamps) { tile.terrain = "swamp"; tile.number = null; tile.extraNumbers = []; }
  const numberedTiles = board.tiles.filter((tile) => tile.terrain !== "sea" && tile.terrain !== "swamp");
  if (state.players.length <= 4 && !numberPool.includes(12) && numberedTiles.length) numberPool[0] = 12;
  for (let index = 0; index < numberedTiles.length; index++) numberedTiles[index].number = numberPool[index] ?? null;
  if (state.players.length <= 4) {
    const twelve = numberedTiles.find((tile) => tile.number === 12) ?? numberedTiles[0];
    if (twelve) { twelve.number = 12; twelve.extraNumbers = [2]; }
  }
  const candidates = board.edges.filter((edge) => edge.tiles.length === 2 && edge.tiles.every((tileId) => board.tiles[tileId].terrain !== "sea"));
  const midpoint = (edge) => ({ x: (board.vertices[edge.a].x + board.vertices[edge.b].x) / 2, y: (board.vertices[edge.a].y + board.vertices[edge.b].y) / 2 });
  const points = candidates.map((edge) => ({ edge, ...midpoint(edge) }));
  const minX = Math.min(...points.map((point) => point.x)); const maxX = Math.max(...points.map((point) => point.x));
  const siteCount = Math.min(9, Math.max(6, Math.round(state.players.length + 2)));
  const chosen = []; const used = new Set();
  for (let index = 0; index < siteCount; index++) {
    const ratio = siteCount === 1 ? 0.5 : index / (siteCount - 1);
    const targetX = minX + (maxX - minX) * ratio;
    const pathY = centerY + 0.2 * (targetX - centerX) + 18 * Math.sin((targetX - centerX) / 45);
    const match = points.filter((point) => !used.has(point.edge.id)).sort((a, b) => Math.abs(a.x - targetX) + Math.abs(a.y - pathY) - (Math.abs(b.x - targetX) + Math.abs(b.y - pathY)))[0];
    if (match) { used.add(match.edge.id); chosen.push(match); }
  }
  chosen.sort((a, b) => a.x - b.x);
  board.bridgeSites = chosen.map(({ edge }) => edge.id);
  board.riverPath = chosen.map(({ x, y }) => ({ x, y }));
  board.riverVertices = [...new Set(chosen.flatMap(({ edge }) => [edge.a, edge.b]))];
  const riverSiteSet = new Set(board.bridgeSites); const riverVertexSet = new Set(board.riverVertices);
  board.riverEdges = candidates.filter((edge) => !riverSiteSet.has(edge.id) && (riverVertexSet.has(edge.a) || riverVertexSet.has(edge.b))).map((edge) => edge.id);
  board.swamps = swamps.map((tile) => tile.id);
  board.robber = board.swamps[0] ?? board.robber;
  board.pirate = null;
  state.coinBank = Math.max(state.coinBank ?? 0, state.players.length <= 4 ? 100 : state.players.length <= 6 ? 152 : 200);
  state.players.forEach((player) => { if (!isExplorersPirates(state)) player.coins = 0; player.coinsUsedThisTurn = 0; player.bridges = []; player.pieces.bridges = 3; });
  state.expansions.traders_barbarians.bridgeSites = board.bridgeSites;
  state.expansions.traders_barbarians.riverEdges = board.riverEdges;
  state.expansions.traders_barbarians.wealthiestId = null;
  state.expansions.traders_barbarians.poorIds = [];
  updateRiverWealth(state);
}

function initializeCaravans(state) {
  if (!isCaravans(state)) return;
  const land = state.board.tiles.filter((tile) => tile.terrain !== "sea");
  const centerX = land.reduce((sum, tile) => sum + tile.x, 0) / Math.max(1, land.length);
  const centerY = land.reduce((sum, tile) => sum + tile.y, 0) / Math.max(1, land.length);
  const desertTiles = land.filter((tile) => tile.terrain === "desert");
  const oasis = [...(desertTiles.length ? desertTiles : land)].sort((a, b) => Math.hypot(a.x - centerX, a.y - centerY) - Math.hypot(b.x - centerX, b.y - centerY))[0];
  oasis.terrain = "oasis"; oasis.number = null; oasis.extraNumbers = [];
  state.board.robber = null;
  const starts = oasis.edges.filter((_, index) => index % 2 === 0).slice(0, 3);
  state.expansions.traders_barbarians.caravanRoutes = starts.map((edgeId) => ({ edges: [], frontVertex: null, startEdge: edgeId }));
  state.expansions.traders_barbarians.camelSupply = state.players.length <= 4 ? 22 : state.players.length <= 6 ? 33 : 44;
  state.players.forEach((player) => { player.caravanDue = false; });
}

export function legalCamelPaths(state) {
  if (!isCaravans(state) || state.expansions.traders_barbarians.camelSupply <= 0) return [];
  const used = new Set(state.expansions.traders_barbarians.caravanRoutes.flatMap((route) => route.edges));
  const candidates = [];
  for (const [routeIndex, route] of state.expansions.traders_barbarians.caravanRoutes.entries()) {
    if (!route.edges.length) {
      if (!used.has(route.startEdge)) candidates.push({ routeIndex, edgeId: route.startEdge });
      continue;
    }
    for (const edgeId of state.board.vertices[route.frontVertex]?.edges ?? []) {
      const edge = state.board.edges[edgeId];
      if (!edge || used.has(edgeId) || !edge.tiles.some((tileId) => state.board.tiles[tileId].terrain !== "sea")) continue;
      candidates.push({ routeIndex, edgeId });
    }
  }
  return candidates;
}

function startCaravanVote(state, initiatorId, continuation) {
  const expansion = state.expansions.traders_barbarians;
  if (!isCaravans(state) || expansion.camelSupply <= 0 || !legalCamelPaths(state).length) {
    if (continuation) { state.phase = continuation.phase; state.currentPlayer = continuation.currentPlayer; }
    return;
  }
  const start = state.players.findIndex((player) => player.id === initiatorId);
  const order = Array.from({ length: state.players.length }, (_, offset) => state.players[(start + offset) % state.players.length].id);
  expansion.caravanVote = { initiatorId, order, index: 0, bids: [], continuation };
  state.phase = "caravan_vote";
  state.currentPlayer = order[0];
  note(state, "The players are voting on the next camel path. Bid wool or grain, then choose a route.", "system");
}

function finishCaravanVote(state) {
  const expansion = state.expansions.traders_barbarians;
  const vote = expansion.caravanVote;
  const legal = legalCamelPaths(state);
  const weighted = new Map();
  for (const bid of vote.bids) weighted.set(bid.edgeId, (weighted.get(bid.edgeId) ?? 0) + bid.votes);
  const total = vote.bids.reduce((sum, bid) => sum + bid.votes, 0);
  const consensus = [...weighted.entries()].sort((a, b) => b[1] - a[1])[0];
  let chosenEdge = consensus && consensus[1] > total / 2 ? consensus[0] : null;
  if (chosenEdge === null) {
    const top = [...vote.bids].sort((a, b) => b.votes - a.votes);
    if (top[0]?.votes > (top[1]?.votes ?? -1)) chosenEdge = top[0].edgeId;
    else chosenEdge = vote.bids.find((bid) => bid.playerId === vote.initiatorId)?.edgeId;
  }
  if (!legal.some((candidate) => candidate.edgeId === chosenEdge)) chosenEdge = legal[0]?.edgeId;
  const placement = legal.find((candidate) => candidate.edgeId === chosenEdge);
  if (placement) {
    const route = expansion.caravanRoutes[placement.routeIndex];
    const edge = state.board.edges[placement.edgeId];
    route.edges.push(placement.edgeId);
    route.frontVertex = route.frontVertex === null ? edge.a : edge.a === route.frontVertex ? edge.b : edge.a;
    expansion.camelSupply--;
    note(state, `A camel extended caravan ${placement.routeIndex + 1}. Camel-adjacent roads count double for Longest Road.`, "build");
  }
  const continuation = vote.continuation;
  delete expansion.caravanVote;
  const roads = new Set(expansion.caravanRoutes.flatMap((route) => route.edges));
  for (const player of state.players) {
    for (const building of player.structures) {
      const adjacentCamels = state.board.vertices[building.vertex].edges.filter((edgeId) => roads.has(edgeId)).length;
      building.caravanBonus = adjacentCamels >= 2;
    }
  }
  updateAwards(state); checkVictory(state);
  if (state.gameOver) return;
  state.phase = continuation?.phase ?? "main";
  state.currentPlayer = continuation?.currentPlayer ?? state.currentPlayer;
}

function refillFishDeck(state) {
  if (state.fishDeck?.length || !state.fishDiscard?.length) return;
  state.fishDeck = [...state.fishDiscard]; state.fishDiscard = [];
  for (let index = state.fishDeck.length - 1; index > 0; index--) { const swap = randomIndex(state, index + 1); [state.fishDeck[index], state.fishDeck[swap]] = [state.fishDeck[swap], state.fishDeck[index]]; }
}

function drawFishToken(state, player) {
  refillFishDeck(state);
  if (!state.fishDeck?.length) return null;
  const index = randomIndex(state, state.fishDeck.length);
  const token = state.fishDeck.splice(index, 1)[0];
  if (token === "old_boot") {
    if (!state.players.some((entry) => entry.oldBoot)) { player.oldBoot = true; note(state, `${player.name} drew the Old Boot. Their victory target is one point higher until they pass it.`, "warning"); }
    else state.fishDiscard.push(token);
    return token;
  }
  if (player.fishTokens.length >= 7) {
    state.fishDeck.splice(index, 0, token);
    if (!player.fishReplacementAvailable && player.fishExchangeUsedTurn !== state.turn) {
      player.fishReplacementAvailable = true;
      player.fishReplacementTurn = state.turn;
      note(state, `${player.name} may exchange one fish token after reaching the seven-token limit.`, "system");
    }
    return null;
  }
  player.fishTokens.push(token);
  return token;
}

export function createGame({ names = ["You"], botCount = 3, settings = {}, extensions = ["core"], customMap = null, teams = false, tbScenario } = {}) {
  const rngState = Math.floor(Math.random() * 0x100000000) >>> 0;
  const scenario = tbScenario ?? settings.tbScenario ?? "fishermen";
  const seafarersScenario = extensions.includes("seafarers") ? settings.seafarersScenario ?? "heading_new_shores" : "heading_new_shores";
  if (extensions.includes("cities_knights") && extensions.includes("seafarers") && seafarersScenario === "cloth_for_catan") throw new Error("Cloth for Catan and Cities & Knights need a dedicated combined setup. Remove one mode to play this scenario.");
  const epMissionOption = settings.epMission ?? "land_ho";
  const seafarersTargets = { heading_new_shores: 14, four_islands: 13, fog_islands: 12, through_desert: 14, forgotten_tribe: 13, cloth_for_catan: 14, wonders_of_catan: 10, new_world: 12 };
  if (extensions.includes("seafarers") && !Object.hasOwn(seafarersTargets, seafarersScenario)) throw new Error("Choose a playable Seafarers scenario.");
  const defaultTarget = extensions.includes("explorers_pirates") ? epMissionOption === "land_ho" ? 8 : epMissionOption === "pirate_lairs" ? 12 : epMissionOption === "explorers_pirates" ? 17 : 15 : extensions.includes("traders_barbarians") && ["caravans", "barbarian_attack", "merchant_trains"].includes(scenario) ? 12 : extensions.includes("seafarers") ? (extensions.includes("cities_knights") ? seafarersTargets[seafarersScenario] + 2 : seafarersTargets[seafarersScenario]) : extensions.includes("cities_knights") ? 13 : DEFAULT_SETTINGS.target;
  const options = { ...DEFAULT_SETTINGS, ...settings, target: settings.target ?? defaultTarget, tbScenario: scenario, epMission: epMissionOption, seafarersScenario };
  if (extensions.includes("traders_barbarians") && !["fishermen", "rivers", "caravans", "barbarian_attack", "merchant_trains"].includes(options.tbScenario)) throw new Error("That Traders & Barbarians scenario is documented but is not playable yet.");
  if (extensions.includes("traders_barbarians") && options.tbScenario === "barbarian_attack" && (extensions.includes("cities_knights") || extensions.includes("seafarers"))) throw new Error("Barbarian Attack with Cities & Knights or Seafarers needs official combination rules that this version has not implemented yet. Start Barbarian Attack on its own or remove that expansion.");
  if (extensions.includes("traders_barbarians") && options.tbScenario === "merchant_trains" && (extensions.includes("cities_knights") || extensions.includes("seafarers"))) throw new Error("Merchant Trains combinations need additional wagon and ship or Cities & Knights rules that this version has not implemented yet. Start Merchant Trains on its own or remove that expansion.");
  if (extensions.includes("seafarers") && extensions.includes("explorers_pirates")) throw new Error("Explorers & Pirates uses a different ship system and cannot be combined with Seafarers.");
  if (extensions.includes("explorers_pirates") && (extensions.includes("cities_knights") || extensions.includes("traders_barbarians"))) throw new Error("This Land Ho! adaptation currently supports the core game, teams, and hidden tiles; Cities & Knights and Traders & Barbarians combinations are not implemented yet.");
  if (extensions.includes("explorers_pirates") && !["land_ho", "pirate_lairs", "fish_for_catan", "spices_for_catan", "explorers_pirates"].includes(options.epMission)) throw new Error("Choose one of the five Explorers & Pirates mission modes.");
  const players = names.map((name, index) => makePlayer(index, name || `Player ${index + 1}`));
  const desired = Math.min(8, Math.max(players.length, names.length + botCount));
  while (players.length < desired) players.push(makePlayer(players.length, `Bot ${players.length}`, { bot: true, difficulty: options.botDifficulty }));
  if (teams && !extensions.includes("teams")) extensions = [...extensions, "teams"];
  const gameMap = extensions.includes("traders_barbarians") && scenario === "barbarian_attack"
    ? null
    : extensions.includes("explorers_pirates")
    ? (options.epMission === "land_ho" && customMap?.tiles?.some((tile) => tile.terrain === "sea") && customMap.tiles.some((tile) => tile.homeIsland) && customMap.tiles.some((tile) => tile.islandId && !tile.homeIsland) ? customMap : createExplorersPiratesMap({ mission: options.epMission, playerCount: players.length }))
    : extensions.includes("seafarers")
      ? (["cloth_for_catan", "wonders_of_catan"].includes(seafarersScenario) ? createSeafarersMap({ scenario: "new_world" }) : customMap?.tiles?.some((tile) => tile.terrain === "sea") ? customMap : createSeafarersMap({ scenario: seafarersScenario }))
    : customMap;
  const board = extensions.includes("traders_barbarians") && scenario === "barbarian_attack" ? createBarbarianAttackMap() : createBoard({ customMap: gameMap, playerCount: players.length });
  if (extensions.includes("seafarers") && ["new_world", "wonders_of_catan"].includes(seafarersScenario)) {
    const landTiles = board.tiles.filter((tile) => tile.terrain !== "sea");
    const visited = new Set();
    let islandIndex = 0;
    for (const start of landTiles) {
      if (visited.has(start.id)) continue;
      const islandId = start.islandId ?? "new-world-" + (++islandIndex);
      const homeIsland = Boolean(start.homeIsland) || (seafarersScenario === "wonders_of_catan" && islandId === "world-main");
      const pending = [start.id];
      visited.add(start.id);
      while (pending.length) {
        const tileId = pending.pop();
        const tile = board.tiles[tileId];
        tile.islandId = islandId;
        tile.homeIsland = homeIsland;
        for (const edgeId of tile.edges) for (const neighborId of board.edges[edgeId].tiles) {
          const neighbor = board.tiles[neighborId];
          if (neighbor?.terrain !== "sea" && !visited.has(neighborId)) { neighbor.islandId = islandId; neighbor.homeIsland = homeIsland; visited.add(neighborId); pending.push(neighborId); }
        }
      }
    }
  }
  if (extensions.includes("seafarers") && seafarersScenario === "wonders_of_catan") {
    const desertNeighbors = new Set(board.tiles.filter((tile) => tile.terrain === "desert")
      .flatMap((tile) => tile.edges.flatMap((edgeId) => board.edges[edgeId].tiles))
      .filter((tileId) => board.tiles[tileId]?.terrain !== "sea" && board.tiles[tileId]?.terrain !== "desert"));
    const safeNumbers = board.tiles.filter((tile) => tile.terrain !== "sea" && tile.terrain !== "desert"
      && !desertNeighbors.has(tile.id) && ![6, 8].includes(tile.number));
    for (const tile of board.tiles.filter((entry) => desertNeighbors.has(entry.id) && [6, 8].includes(entry.number))) {
      const swap = safeNumbers.shift();
      if (!swap) break;
      [tile.number, swap.number] = [swap.number, tile.number];
    }
  }
  const setupOrder = extensions.includes("explorers_pirates")
    ? [...players.map((p) => p.id), ...players.map((p) => p.id).reverse(), ...players.flatMap((p) => [p.id, p.id])]
    : seafarersScenario === "cloth_for_catan"
      ? [...players.map((p) => p.id), ...players.map((p) => p.id).reverse(), ...players.map((p) => p.id)]
      : [...players.map((p) => p.id), ...players.map((p) => p.id).reverse()];
  const state = {
    version: 1, gameId: `${Date.now()}-${Math.random().toString(36).slice(2)}`, rngState, actionHistory: [], offerSequence: 1, players, board, settings: options, extensions, expansions: {}, teams: teams || extensions.includes("teams"), fog: null,
    phase: "setup_settlement", setupIndex: 0, setupOrder, setupVerticesByPlayer: {}, turn: 0, round: 0, currentPlayer: setupOrder[0],
    dice: null, diceDeck: createDiceDeck(), eventDie: null, devDeck: extensions.includes("cities_knights") ? [] : isBarbarianAttack({ extensions, expansions: { traders_barbarians: { scenario } } }) ? shuffle([...Array(4).fill("capture"), ...Array(14).fill("knighthood"), ...Array(4).fill("swift_knight"), ...Array(4).fill("treason")]) : shuffle(players.length > 6 ? [...DEVELOPMENT_DECK, ...DEVELOPMENT_DECK] : players.length > 4 ? [...DEVELOPMENT_DECK, ...Array(6).fill("knight"), "monopoly", "year_of_plenty", "road_building"] : DEVELOPMENT_DECK), bank: Object.fromEntries(RESOURCES.map((resource) => [resource, players.length > 6 ? 30 : players.length > 4 ? 24 : 19])), commodityBank: Object.fromEntries(COMMODITIES.map((commodity) => [commodity, players.length > 6 ? 24 : players.length > 4 ? 18 : 12])), coinBank: isBarbarianAttack({ extensions, expansions: { traders_barbarians: { scenario } } }) ? 40 : 100, barbarianPosition: 0, barbarianAttacks: 0, offers: [], messages: [], log: [], gameOver: null, awardHolders: { road: null, army: null }, pendingDiscards: [], pendingRobberVictims: [], pendingGoldChoices: [], pendingDefenseRewards: [], pendingProgressDiscards: [], pendingRollResolution: null, pendingKnightDisplacement: null, usedDevelopment: false, freeRoads: 0, previousDice: [], lastRoll: null,
  };
  createRuleSet(extensions, options).initialize(state);
  if (extensions.includes("cities_knights") && extensions.includes("seafarers")) {
    state.expansions.seafarers.pendingInitialPirate = state.board.pirate;
    state.board.robber = null;
    state.board.pirate = null;
  }
  if (isBarbarianAttack(state)) {
    state.board.robber = null;
    state.expansions.traders_barbarians.barbarianSupply = 34;
    state.expansions.traders_barbarians.cardDiscard = [];
    state.players.forEach((player) => { player.barbarianKnights = []; player.prisoners = 0; player.pieces.knights = 6; });
  }
  if (isExplorersPirates(state)) {
    state.players.forEach((player) => { player.coins = 2; });
    state.coinBank = Math.max(0, state.coinBank - state.players.length * 2);
    state.board.ports = [];
    state.board.robber = null;
    state.board.pirate = null;
    state.devDeck = [];
    state.expansions.explorers_pirates.revealedTiles = state.board.tiles.filter((tile) => tile.homeIsland || (tile.terrain === "sea" && !tile.islandId)).map((tile) => tile.id);
  }
  initializeFishermen(state);
  initializeRivers(state);
  initializeCaravans(state);
  if (extensions.includes("cities_knights")) {
    state.board.robber = null;
    if (extensions.includes("seafarers")) state.board.pirate = null;
    state.progressDecks = Object.fromEntries(Object.entries(PROGRESS_DECKS).map(([track, cards]) => [track, shuffle(cards)]));
    state.expansions.cities_knights.metropolises = { science: null, trade: null, politics: null };
  }
  if (options.setupVariant === "quick") {
    if (isExplorersPirates(state)) {
      const order = state.players.map((p) => p.id);
      const pickSpot = (playerId) => {
        const spots = legalVertices(state, playerId, true).map((vertexId) => ({ vertexId, score: state.board.vertices[vertexId].tiles.reduce((sum, tileId) => sum + pipValue(state.board.tiles[tileId].number), 0) })).sort((a, b) => b.score - a.score);
        const chosen = spots[randomIndex(state, Math.min(3, spots.length))];
        if (!chosen) throw new Error("The board ran out of legal setup spots.");
        return chosen.vertexId;
      };
      order.forEach((playerId, index) => {
        state.setupIndex = index; state.currentPlayer = playerId;
        const vertexId = pickSpot(playerId);
        placeSettlement(state, playerById(state, playerId), vertexId, true);
        state.setupVerticesByPlayer[playerId] = { harborVertex: vertexId };
      });
      [...order].reverse().forEach((playerId, index) => {
        state.setupIndex = order.length + index; state.currentPlayer = playerId;
        const vertexId = pickSpot(playerId);
        placeSettlement(state, playerById(state, playerId), vertexId, true);
        state.setupVerticesByPlayer[playerId].settlementVertex = vertexId;
      });
      order.forEach((playerId, index) => {
        const player = playerById(state, playerId);
        state.setupIndex = order.length * 2 + index * 2; state.currentPlayer = playerId;
        const settlementVertex = state.setupVerticesByPlayer[playerId].settlementVertex;
        state.lastSetupVertex = settlementVertex;
        const roads = legalRoads(state, playerId, settlementVertex);
        if (!roads.length) throw new Error("The board ran out of legal setup roads.");
        placeRoad(state, player, roads[randomIndex(state, roads.length)], true);
        state.setupIndex++;
        const ships = legalExplorerStarterShipEdges(state, playerId);
        if (!ships.length) throw new Error("The board ran out of sea routes for a starting settler ship.");
        placeExplorerStarterShip(state, player, state.setupVerticesByPlayer[playerId].harborVertex, ships[randomIndex(state, ships.length)]);
      });
    } else {
      for (const playerId of state.setupOrder) {
        const player = playerById(state, playerId);
        state.currentPlayer = playerId;
        const spots = legalVertices(state, playerId, true).filter((vertexId) => legalRoads(state, playerId, vertexId).length > 0).map((vertexId) => ({ vertexId, score: state.board.vertices[vertexId].tiles.reduce((sum, tileId) => sum + pipValue(state.board.tiles[tileId].number), 0) })).sort((a, b) => b.score - a.score);
        const chosen = spots[randomIndex(state, Math.min(3, spots.length))];
        if (!chosen) throw new Error("The board ran out of legal setup spots.");
        placeSettlement(state, player, chosen.vertexId, true);
        state.lastSetupVertex = chosen.vertexId;
        const roads = legalRoads(state, playerId, chosen.vertexId);
        if (!roads.length) throw new Error("The board ran out of legal setup roads.");
        placeRoad(state, player, roads[randomIndex(state, roads.length)], true);
        state.setupIndex++;
      }
    }
    state.phase = "main"; state.setupIndex = state.setupOrder.length; state.turn = 0; state.round = 0; state.currentPlayer = state.players[0].id;
    note(state, "Quick setup is complete. Roll to begin the game.", "system");
  }
  note(state, `A new table is ready for ${players.length} players.`, "system");
  state.replayStart = structuredClone(state);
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
    const landTiles = vertex.tiles.map((tileId) => state.board.tiles[tileId]).filter((tile) => tile.terrain !== "sea");
    if (!landTiles.length || landTiles.some((tile) => isBarbarianAttack(state) && tile.conquered) || landTiles.some((tile) => blockedByUncapturedLair(state, tile.id) || (!setup && blockedByUnvisitedSpice(state, playerId, tile.id)))) return false;
    if (state.settings.seafarersScenario === "forgotten_tribe" && !landTiles.some((tile) => Number.isInteger(tile.number))) return false;
    if (isClothForCatan(state) && landTiles.some((tile) => !tile.homeIsland)) return false;
    if (setup && isWondersOfCatan(state) && (vertex.wonderForbiddenSetup || !landTiles.some((tile) => tile.islandId === "world-main"))) return false;
    if (isExplorersPirates(state) && !setup && landTiles.some((tile) => tile.islandId && !tile.homeIsland && !(state.expansions.explorers_pirates?.revealedTiles ?? []).includes(tile.id))) return false;
    const anySeafarersHome = ["four_islands", "fog_islands", "new_world"].includes(state.settings.seafarersScenario);
    if (setup && (state.extensions.includes("seafarers") || isExplorersPirates(state)) && !landTiles.some((tile) => tile.homeIsland || (state.extensions.includes("seafarers") && anySeafarersHome))) return false;
    if (setup && isExplorersPirates(state) && state.setupIndex < state.players.length
      && !vertex.edges.some((edgeId) => state.board.edges[edgeId].tiles.some((tileId) => state.board.tiles[tileId].terrain === "sea"))) return false;
    if (structureAt(state, vertex.id) || state.players.some((entry) => (entry.knights ?? []).some((knight) => knight.vertex === vertex.id))) return false;
    if (vertex.edges.some((edgeId) => {
      const edge = state.board.edges[edgeId];
      const other = edge.a === vertex.id ? edge.b : edge.a;
      return !!structureAt(state, other);
    })) return false;
    if (setup) return true;
    return vertex.edges.some((edgeId) => player.roads.includes(edgeId) || (player.bridges ?? []).includes(edgeId)
      || (state.extensions.includes("seafarers") && (player.ships ?? []).some((ship) => ship.edge === edgeId)));
  }).map((vertex) => vertex.id);
}

export function legalKnightVertices(state, playerId) {
  const player = playerById(state, playerId);
  if (!player) return [];
  const occupied = new Set(state.players.flatMap((entry) => (entry.knights ?? []).map((knight) => knight.vertex)));
  return state.board.vertices.filter((vertex) => !structureAt(state, vertex.id) && !occupied.has(vertex.id)
    && vertex.edges.some((edgeId) => knightRouteEdgeOwned(state, player, edgeId))).map((vertex) => vertex.id);
}

function knightRouteEdgeOwned(state, player, edgeId) {
  return player.roads.includes(edgeId) || (player.bridges ?? []).includes(edgeId)
    || (state.extensions.includes("seafarers") && (player.ships ?? []).some((ship) => ship.edge === edgeId));
}

function knightRouteReachableVertices(state, player, fromVertex) {
  const reachable = new Set([fromVertex]); const queue = [fromVertex];
  while (queue.length) {
    const current = queue.shift();
    const blocked = current !== fromVertex
      && (state.players.some((entry) => entry.id !== player.id && entry.structures.some((building) => building.vertex === current))
        || state.players.some((entry) => entry.id !== player.id && entry.knights.some((unit) => unit.vertex === current)));
    if (blocked) continue;
    for (const edgeId of state.board.vertices[current]?.edges ?? []) {
      if (!knightRouteEdgeOwned(state, player, edgeId)) continue;
      const edge = state.board.edges[edgeId]; const next = edge.a === current ? edge.b : edge.a;
      if (reachable.has(next)) continue;
      reachable.add(next); queue.push(next);
    }
  }
  return [...reachable].filter((vertexId) => vertexId !== fromVertex
    && state.board.vertices[vertexId]?.edges.some((edgeId) => knightRouteEdgeOwned(state, player, edgeId)));
}

export function legalKnightRelocations(state, playerId, fromVertex) {
  const player = playerById(state, playerId);
  if (!player || !state.extensions.includes("cities_knights")) return [];
  return knightRouteReachableVertices(state, player, Number(fromVertex)).filter((vertexId) => !structureAt(state, vertexId)
    && !state.players.some((entry) => entry.knights.some((unit) => unit.vertex === vertexId)));
}

export function legalKnightMoves(state, playerId, fromVertex = null) {
  const player = playerById(state, playerId);
  if (!player || !state.extensions.includes("cities_knights")) return [];
  const knights = player.knights.filter((knight) => knight.active && knight.activatedTurn < state.turn && knight.actedTurn !== state.turn && (fromVertex === null || knight.vertex === fromVertex));
  const output = [];
  for (const knight of knights) for (const vertexId of knightRouteReachableVertices(state, player, knight.vertex)) {
    if (structureAt(state, vertexId)) continue;
    const occupant = state.players.flatMap((entry) => entry.knights.filter((unit) => unit.vertex === vertexId).map((unit) => ({ playerId: entry.id, unit })))[0];
    if (occupant) {
      if (occupant.playerId !== playerId && knight.strength > occupant.unit.strength) output.push({ fromVertex: knight.vertex, toVertex: vertexId, displacedPlayerId: occupant.playerId });
      continue;
    }
    output.push({ fromVertex: knight.vertex, toVertex: vertexId });
  }
  return output;
}

function visibleVictoryPoints(state, player) {
  const buildings = player.structures.filter((item) => !isBuildingConquered(state, item)).reduce((sum, item) => sum + (item.kind === "city" || item.kind === "harbor" ? 2 : 1) + (item.metropolis ? 2 : 0), 0);
  return buildings + (isBarbarianAttack(state) ? Math.floor((player.prisoners ?? 0) / 2) : 0) + (player.scenarioVP ?? 0) + (state.awardHolders.road === player.id ? 2 : 0) + (state.awardHolders.army === player.id ? 2 : 0)
    + (isRivers(state) && state.expansions.traders_barbarians.wealthiestId === player.id ? 1 : 0)
    - (isRivers(state) && state.expansions.traders_barbarians.poorIds?.includes(player.id) ? 2 : 0);
}

export function legalRobberTiles(state) {
  if (state.extensions.includes("cities_knights") && !state.barbarianAttacks) return [];
  const candidates = state.board.tiles.filter((tile) => tile.id !== state.board.robber && tile.terrain !== "sea" && tile.terrain !== "oasis" && (state.settings.seafarersScenario !== "forgotten_tribe" || Number.isInteger(tile.number)));
  if (!state.settings.friendlyRobber) return candidates.map((tile) => tile.id);
  const safe = candidates.filter((tile) => tile.vertices.every((vertexId) => {
    const ownerId = structureAt(state, vertexId)?.playerId;
    const owner = ownerId === undefined ? null : playerById(state, ownerId);
    return !owner || visibleVictoryPoints(state, owner) > 2;
  }));
  if (safe.length) return safe.map((tile) => tile.id);
  const desert = state.board.tiles.find((tile) => tile.terrain === "desert");
  return state.settings.seafarersScenario === "forgotten_tribe" ? candidates.map((tile) => tile.id) : desert ? [desert.id] : candidates.map((tile) => tile.id);
}

export function legalRobberChaseTiles(state) {
  return legalRobberTiles(state).filter((tileId) => state.board.tiles[tileId]?.number != null);
}

export function legalPirateTiles(state) {
  return state.board.tiles.filter((tile) => tile.terrain === "sea" && tile.id !== state.board.pirate).map((tile) => tile.id);
}

function legalKnightChaseVertices(state, playerId, tileId, terrain) {
  const player = playerById(state, playerId);
  const tile = state.board.tiles[tileId];
  if (!player || !tile || !state.extensions.includes("cities_knights") || !state.barbarianAttacks || (terrain === "land" ? ["sea", "oasis"].includes(tile.terrain) : tile.terrain !== "sea")) return [];
  return player.knights.filter((knight) => knight.active && knight.activatedTurn < state.turn && knight.actedTurn !== state.turn
    && tile.vertices.includes(knight.vertex)).map((knight) => knight.vertex);
}

export function legalKnightRobberVertices(state, playerId) {
  if (state.board.robber === null || state.board.robber === undefined) return [];
  return legalKnightChaseVertices(state, playerId, state.board.robber, "land");
}

export function legalKnightPirateVertices(state, playerId) {
  if (!state.extensions.includes("seafarers") || state.board.pirate === null || state.board.pirate === undefined) return [];
  const tile = state.board.tiles[state.board.pirate];
  return tile?.terrain === "sea" ? legalKnightChaseVertices(state, playerId, tile.id, "sea") : [];
}

export function legalRoads(state, playerId, setupVertex = null) {
  const player = playerById(state, playerId);
  if (!player || player.pieces.roads >= 15) return [];
  return state.board.edges.filter((edge) => {
    if (roadAt(state, edge.id)) return false;
    if (isRivers(state) && state.board.bridgeSites?.includes(edge.id)) return false;
    if (!edge.tiles.some((tileId) => state.board.tiles[tileId].terrain !== "sea")) return false;
    if (isBarbarianAttack(state) && edge.tiles.some((tileId) => state.board.tiles[tileId].conquered)) return false;
    if (edge.tiles.some((tileId) => blockedByUncapturedLair(state, tileId) || blockedByUnvisitedSpice(state, playerId, tileId))) return false;
    if (isExplorersPirates(state) && edgeTouchesUnexploredIsland(state, edge.id)) return false;
    if (!isExplorersPirates(state) && state.players.some((entry) => (entry.ships ?? []).some((ship) => ship.edge === edge.id))) return false;
    if (isExplorersPirates(state) && state.players.reduce((sum, entry) => sum + (entry.ships ?? []).filter((ship) => ship.edge === edge.id).length, 0) >= 2) return false;
    if (setupVertex !== null) return edge.a === setupVertex || edge.b === setupVertex;
    if (state.players.some((entry) => entry.id !== playerId && (entry.knights ?? []).some((knight) => knight.vertex === edge.a || knight.vertex === edge.b))) return false;
    const endpoints = [edge.a, edge.b];
    return endpoints.some((vertexId) => {
      const building = structureAt(state, vertexId);
      if (building) return building.playerId === playerId;
      const knightOwner = state.players.find((entry) => entry.knights?.some((knight) => knight.vertex === vertexId));
      if (knightOwner) return knightOwner.id === playerId;
      return state.board.vertices[vertexId].edges.some((edgeId) => player.roads.includes(edgeId) || (player.bridges ?? []).includes(edgeId));
    });
  }).map((edge) => edge.id);
}

export function legalExplorerStarterShipEdges(state, playerId) {
  if (!isExplorersPirates(state)) return [];
  const harborVertex = state.setupVerticesByPlayer?.[playerId]?.harborVertex
    ?? playerById(state, playerId)?.structures.find((building) => building.kind === "harbor")?.vertex;
  if (harborVertex == null) return [];
  return state.board.vertices[harborVertex].edges.filter((edgeId) => edgeHasSea(state, edgeId)
    && state.players.reduce((count, player) => count + player.ships.filter((ship) => ship.edge === edgeId).length, 0) < 2);
}

export function legalBridges(state, playerId) {
  const player = playerById(state, playerId);
  if (!player || !isRivers(state) || player.pieces.bridges <= 0) return [];
  const ownRoutes = new Set([...player.roads, ...(player.bridges ?? [])]);
  return (state.board.bridgeSites ?? []).filter((edgeId) => {
    if (roadAt(state, edgeId) || state.players.some((entry) => (entry.ships ?? []).some((ship) => ship.edge === edgeId))) return false;
    const edge = state.board.edges[edgeId];
    if (!edge) return false;
    if ([edge.a, edge.b].some((vertexId) => {
      const building = structureAt(state, vertexId);
      return building && building.playerId !== playerId;
    })) return false;
    return [edge.a, edge.b].some((vertexId) => {
      const building = structureAt(state, vertexId);
      return building?.playerId === playerId || state.board.vertices[vertexId].edges.some((adjacentId) => ownRoutes.has(adjacentId));
    });
  });
}

export function legalShips(state, playerId, ignoreEdge = null) {
  const player = playerById(state, playerId);
  const shipLimit = isExplorersPirates(state) ? 3 : 15;
  if (!player || (player.pieces.ships >= shipLimit && ignoreEdge === null)) return [];
  if (isExplorersPirates(state)) return legalExplorerShips(state, player, ignoreEdge);
  if (!state.extensions.includes("seafarers")) return [];
  const ownShips = (player.ships ?? []).filter((ship) => ship.edge !== ignoreEdge);
  return state.board.edges.filter((edge) => {
    if (edge.id === ignoreEdge) return false;
    if (!edge.tiles.some((tileId) => state.board.tiles[tileId].terrain === "sea")) return false;
    if (roadAt(state, edge.id) || state.players.some((entry) => (entry.ships ?? []).some((ship) => ship.edge === edge.id && !(entry.id === playerId && edge.id === ignoreEdge)))) return false;
    if (edge.tiles.some((tileId) => tileId === state.board.pirate && state.board.tiles[tileId].terrain === "sea")) return false;
    return [edge.a, edge.b].some((vertexId) => {
      const building = structureAt(state, vertexId);
      if (building) return building.playerId === playerId;
      return ownShips.some((ship) => {
        const adjoining = state.board.edges[ship.edge];
        return adjoining && (adjoining.a === vertexId || adjoining.b === vertexId);
      });
    });
  }).map((edge) => edge.id);
}

export function legalShipMoves(state, playerId) {
  const player = playerById(state, playerId);
  if (!player) return [];
  if (isExplorersPirates(state)) return legalExplorerShipMoves(state, player);
  if (!state.extensions.includes("seafarers") || player.shipMoveTurn === state.turn) return [];
  return (player.ships ?? []).filter((ship) => ship.builtTurn < state.turn && ship.movedTurn !== state.turn && !(isClothForCatan(state) && state.board.tiles.some((tile) => tile.feature === "cloth_village" && state.expansions.seafarers.villageLinks?.[playerId]?.[tile.id] && tile.edges.includes(ship.edge)))).flatMap((ship) => {
    const edge = state.board.edges[ship.edge];
    if (!edge) return [];
    if (edge.tiles.some((tileId) => tileId === state.board.pirate)) return [];
    const sides = [edge.a, edge.b].map((start) => {
      const visited = new Set([start]); const queue = [start];
      while (queue.length) {
        const current = queue.shift();
        for (const shipEdgeId of player.ships.map((entry) => entry.edge).filter((id) => id !== ship.edge)) {
          const adjoining = state.board.edges[shipEdgeId];
          if (!adjoining || ![adjoining.a, adjoining.b].includes(current)) continue;
          const other = adjoining.a === current ? adjoining.b : adjoining.a;
          if (!visited.has(other)) { visited.add(other); queue.push(other); }
        }
      }
      return visited;
    });
    const buildingSides = sides.map((vertices) => player.structures.some((building) => vertices.has(building.vertex)));
    if (buildingSides.every(Boolean)) return [];
    const openEnd = [edge.a, edge.b].some((vertexId) => {
      const building = structureAt(state, vertexId);
      if (building?.playerId === playerId) return false;
      return !(player.ships ?? []).some((other) => other.edge !== ship.edge && [state.board.edges[other.edge]?.a, state.board.edges[other.edge]?.b].includes(vertexId));
    });
    if (!openEnd) return [];
    return legalShips(state, playerId, ship.edge).map((toEdge) => ({ fromEdge: ship.edge, toEdge }));
  });
}

export function legalExplorerCouncilDockEdges(state) {
  const dockEdges = [];
  for (const tile of state.board.tiles.filter((entry) => entry.feature === "council")) {
    const indexes = tile.councilDockIndexes?.length ? tile.councilDockIndexes : [0, 3];
    const vertices = new Set(indexes.map((index) => tile.vertices[index]).filter(Number.isInteger));
    for (const edgeId of tile.edges) {
      const edge = state.board.edges[edgeId];
      if (edge && edge.tiles.includes(tile.id) && [edge.a, edge.b].some((vertexId) => vertices.has(vertexId))) dockEdges.push(edgeId);
    }
  }
  return [...new Set(dockEdges)];
}

export function legalExplorerSettleVertices(state, playerId) {
  const player = playerById(state, playerId);
  if (!player || !isExplorersPirates(state) || player.pieces.settlements >= 5) return [];
  const revealed = new Set(state.expansions.explorers_pirates?.revealedTiles ?? []);
  const candidates = new Set();
  for (const ship of player.ships.filter((entry) => entry.cargo?.settler)) {
    const edge = state.board.edges[ship.edge];
    for (const vertexId of [edge.a, edge.b]) {
      const vertex = state.board.vertices[vertexId];
      if (vertex.tiles.some((tileId) => blockedByUncapturedLair(state, tileId))) continue;
      const visibleLand = vertex.tiles.some((tileId) => {
        const tile = state.board.tiles[tileId];
        return tile.terrain !== "sea" && revealed.has(tileId) && !blockedByUncapturedLair(state, tileId);
      });
      if (!visibleLand || structureAt(state, vertexId) || state.players.some((entry) => (entry.knights ?? []).some((unit) => unit.vertex === vertexId))) continue;
      if (vertex.edges.some((edgeId) => {
        const edgeAtVertex = state.board.edges[edgeId];
        const other = edgeAtVertex.a === vertexId ? edgeAtVertex.b : edgeAtVertex.a;
        return !!structureAt(state, other);
      })) continue;
      candidates.add(vertexId);
    }
  }
  return [...candidates];
}

function edgeHasSea(state, edgeId) {
  const edge = state.board.edges[edgeId];
  return Boolean(edge && (edge.tiles.some((tileId) => state.board.tiles[tileId]?.terrain === "sea") || (isExplorersPirates(state) && edge.tiles.length === 1)));
}

function edgeTouchesUnexploredIsland(state, edgeId) {
  const revealed = new Set(state.expansions.explorers_pirates?.revealedTiles ?? []);
  return (state.board.edges[edgeId]?.tiles ?? []).some((tileId) => {
    const tile = state.board.tiles[tileId];
    return tile && tile.islandId && !tile.homeIsland && !revealed.has(tileId);
  });
}

function legalExplorerShips(state, player, ignoreEdge = null) {
  const occupants = (edgeId) => state.players.reduce((sum, entry) => sum + entry.ships.filter((ship) => ship.edge === edgeId && !(entry.id === player.id && edgeId === ignoreEdge)).length, 0);
  return state.board.edges.filter((edge) => {
    if (edge.id === ignoreEdge) return false;
    if (!edgeHasSea(state, edge.id) || edgeTouchesUnexploredIsland(state, edge.id)) return false;
    if (player.ships.some((ship) => ship.edge === edge.id && edge.id !== ignoreEdge)) return false;
    if (occupants(edge.id) >= 2) return false;
    return [edge.a, edge.b].some((vertexId) => player.structures.some((building) => building.kind === "harbor" && building.vertex === vertexId));
  }).map((edge) => edge.id);
}

function legalExplorerShipMoves(state, player) {
  return player.ships.filter((ship) => (ship.movementLeft ?? 0) > 0 && (player.movingShipEdge == null || player.movingShipEdge === ship.edge)).flatMap((ship) => {
    const edge = state.board.edges[ship.edge];
    if (!edge) return [];
    const adjacent = new Set([edge.a, edge.b]);
    return state.board.edges.filter((target) => target.id !== edge.id && edgeHasSea(state, target.id)
      && [target.a, target.b].some((vertexId) => adjacent.has(vertexId))
      && !player.ships.some((other) => other !== ship && other.edge === target.id)
      && state.players.reduce((sum, entry) => sum + entry.ships.filter((other) => other.edge === target.id).length, 0) < 2)
      .filter((target) => {
        const expansion = state.expansions.explorers_pirates;
        const hostilePirate = state.board.pirate != null && expansion?.piratePlayerId !== player.id;
        const entersPirate = hostilePirate && [edge, target].some((route) => route.tiles.includes(state.board.pirate));
        return !entersPirate || ship.pirateTributePaidTurn === state.turn || (player.coins ?? 0) > 0;
      })
      .map((target) => ({ fromEdge: edge.id, toEdge: target.id }));
  });
}

function recalculatePoints(state) {
  const caravanEdges = new Set(isCaravans(state) ? state.expansions.traders_barbarians.caravanRoutes.flatMap((route) => route.edges) : []);
  const epBonus = state.expansions.explorers_pirates?.missionBonusHolders ?? {};
  for (const player of state.players) player.points = player.structures.filter((item) => !isBuildingConquered(state, item)).reduce((sum, item) => sum + (item.kind === "city" || item.kind === "harbor" ? 2 : 1) + (item.metropolis ? 2 : 0) + (isCaravans(state) && state.board.vertices[item.vertex].edges.filter((edgeId) => caravanEdges.has(edgeId)).length >= 2 ? 1 : 0) + wagonBonusPointsAtVertex(state, item.vertex), 0) + player.development.filter((card) => card.type === "victory_point").length + (player.progressCards ?? []).filter((card) => card.victoryPoint).length + (isBarbarianAttack(state) ? Math.floor((player.prisoners ?? 0) / 2) : 0) + (player.scenarioVP ?? 0) + (isClothForCatan(state) ? Math.floor((player.cloth ?? 0) / 2) : 0) + (state.expansions.cities_knights?.merchant?.playerId === player.id ? 1 : 0) + (isRivers(state) && state.expansions.traders_barbarians.wealthiestId === player.id ? 1 : 0) - (isRivers(state) && state.expansions.traders_barbarians.poorIds?.includes(player.id) ? 2 : 0) + (Object.values(epBonus).includes(player.id) ? 1 : 0);
  if (state.awardHolders.road !== null) playerById(state, state.awardHolders.road).points += 2;
  if (state.awardHolders.army !== null) playerById(state, state.awardHolders.army).points += 2;
}

function roadLength(state, player) {
  const owned = [...player.roads.map((edgeId) => ({ edgeId, segmentId: `r${edgeId}`, type: "road" })), ...(player.bridges ?? []).map((edgeId) => ({ edgeId, segmentId: `b${edgeId}`, type: "road" })), ...(player.ships ?? []).map((ship) => ({ edgeId: ship.edge, segmentId: `s${ship.edge}`, type: "ship" }))];
  for (const edgeId of player.roads) if (wagonOnRoadCount(state, player.id, edgeId)) owned.push({ edgeId, segmentId: `w${edgeId}`, type: "road" });
  const camelEdges = new Set(isCaravans(state) ? state.expansions.traders_barbarians.caravanRoutes.flatMap((route) => route.edges) : []);
  let best = 0;
  function walk(vertexId, used, lastType, length) {
    if (length > best) best = length;
    const building = structureAt(state, vertexId);
    const knight = state.players.flatMap((entry) => (entry.knights ?? []).map((unit) => ({ ...unit, playerId: entry.id }))).find((unit) => unit.vertex === vertexId);
    if (building && building.playerId !== player.id) return;
    if (knight && knight.playerId !== player.id) return;
    for (const { edgeId, segmentId, type } of owned) {
      const edge = state.board.edges[edgeId];
      if (!edge || !state.board.vertices[vertexId].edges.includes(edgeId) || used.has(segmentId)) continue;
      if (lastType && lastType !== type && building?.playerId !== player.id) continue;
      const next = edge.a === vertexId ? edge.b : edge.a;
      used.add(segmentId); walk(next, used, type, length + 1 + Number(camelEdges.has(edgeId))); used.delete(segmentId);
    }
  }
  for (const { edgeId, segmentId, type } of owned) { const edge = state.board.edges[edgeId]; const length = 1 + Number(camelEdges.has(edgeId)); walk(edge.a, new Set([segmentId]), type, length); walk(edge.b, new Set([segmentId]), type, length); }
  return best;
}

export function longestTradeRoute(state, playerId) {
  const player = playerById(state, playerId);
  return player ? roadLength(state, player) : 0;
}

export function legalBarbarianKnightMoves(state, playerId, fromEdge, maxSteps = 3) {
  if (!isBarbarianAttack(state) || state.phase !== "barbarian_movement") return [];
  const player = playerById(state, playerId);
  const knight = player?.barbarianKnights?.find((entry) => entry.edge === Number(fromEdge));
  if (!knight || knight.movedTurn === state.turn) return [];
  const limit = Math.max(1, Math.min(5, Number(maxSteps) || 3));
  const occupied = new Set(state.players.flatMap((entry) => entry.barbarianKnights.map((unit) => unit.edge)).filter((edgeId) => edgeId !== knight.edge));
  const castleEdges = new Set(state.board.tiles[state.board.castleHexId]?.edges ?? []);
  const queue = [{ edgeId: knight.edge, steps: 0, seen: new Set([knight.edge]) }];
  const best = new Map();
  while (queue.length) {
    const current = queue.shift();
    if (current.steps >= limit) continue;
    const edge = state.board.edges[current.edgeId];
    const vertices = [edge.a, edge.b];
    for (const nextId of new Set(vertices.flatMap((vertexId) => state.board.vertices[vertexId].edges))) {
      if (current.seen.has(nextId)) continue;
      const steps = current.steps + 1;
      const nextSeen = new Set(current.seen); nextSeen.add(nextId);
      const prior = best.get(nextId);
      if (prior === undefined || steps < prior) best.set(nextId, steps);
      if (nextId !== knight.edge && !occupied.has(nextId) && !castleEdges.has(nextId)) queue.push({ edgeId: nextId, steps, seen: nextSeen });
      else queue.push({ edgeId: nextId, steps, seen: nextSeen });
    }
  }
  return [...best.entries()].filter(([edgeId, steps]) => steps > 0 && edgeId !== knight.edge && !occupied.has(edgeId) && !castleEdges.has(edgeId))
    .map(([edgeId, steps]) => ({ fromEdge: knight.edge, toEdge: edgeId, steps }));
}

function updateAwards(state) {
  if (isExplorersPirates(state) || isClothForCatan(state)) {
    state.awardHolders.road = null;
    state.awardHolders.army = null;
    recalculatePoints(state);
    return;
  }
  const roads = state.players.map((player) => ({ id: player.id, value: roadLength(state, player) })).sort((a, b) => b.value - a.value);
  const roadHolder = state.awardHolders.road;
  if (roads[0]?.value >= 5 && (roads.length === 1 || roads[0].value > roads[1].value)) state.awardHolders.road = roads[0].id;
  else if (roads[0]?.value >= 5 && roads[0].value === roads[1]?.value && roads.some((entry) => entry.id === roadHolder && entry.value === roads[0].value)) state.awardHolders.road = roadHolder;
  else if (roads[0]?.value < 5 || (roads[0]?.value === roads[1]?.value && !roads.some((entry) => entry.id === roadHolder && entry.value === roads[0].value))) state.awardHolders.road = null;
  const armies = state.extensions.includes("cities_knights") || isBarbarianAttack(state) ? [] : state.players.map((player) => ({ id: player.id, value: player.playedKnights })).sort((a, b) => b.value - a.value);
  if (state.extensions.includes("cities_knights") || isBarbarianAttack(state)) state.awardHolders.army = null;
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
    if ([edge.a, edge.b].some((vertexId) => player.structures.some((building) => building.vertex === vertexId && !isBuildingConquered(state, building)))) {
      if (port.resource === resource) ratio = Math.min(ratio, 2);
      else if (!port.resource) ratio = Math.min(ratio, 3);
    }
  }
  return ratio;
}

function production(state, total) {
  const yielded = Object.fromEntries(state.players.map((player) => [player.id, blankResources()]));
  const commodities = Object.fromEntries(state.players.map((player) => [player.id, blankCommodities()]));
  const received = Object.fromEntries(state.players.map((player) => [player.id, { resources: blankResources(), commodities: blankCommodities() }]));
  const goldChoices = Object.fromEntries(state.players.map((player) => [player.id, 0]));
  const fishChoices = Object.fromEntries(state.players.map((player) => [player.id, 0]));
  const explorerGold = Object.fromEntries(state.players.map((player) => [player.id, 0]));
  const shortages = [];
  for (const tile of state.board.tiles) {
    if (isFishermen(state) && tile.terrain === "lake" && tile.fishNumbers?.includes(total) && tile.id !== state.board.robber) {
      for (const vertexId of tile.vertices) { const building = structureAt(state, vertexId); if (building) fishChoices[building.playerId] += building.kind === "city" ? 2 : 1; }
    }
    if (![tile.number, ...(tile.extraNumbers ?? [])].includes(total) || tile.id === state.board.robber || tile.terrain === "desert" || tile.conquered) continue;
    if (tile.terrain === "sea") continue;
    if (tile.feature === "cloth_village") {
      const expansion = state.expansions.seafarers;
      const village = expansion.villages?.[tile.id];
      if (!village || village.cloth <= 0) continue;
      for (const recipient of state.players) if (expansion.villageLinks?.[recipient.id]?.[tile.id]) {
        if (village.cloth > 0) village.cloth--;
        else if (expansion.generalCloth > 0) expansion.generalCloth--;
        else continue;
        recipient.cloth = (recipient.cloth ?? 0) + 1;
        note(state, recipient.name + " received 1 cloth from a village.", "production");
      }
      continue;
    }
    if (tile.terrain === "gold_fields") {
      const lair = state.expansions.explorers_pirates?.pirateLairs?.[tile.id];
      if (isExplorersPirates(state) && lair && !lair.captured) continue;
      for (const vertexId of tile.vertices) {
        const building = structureAt(state, vertexId);
        if (building) {
          if (isExplorersPirates(state)) explorerGold[building.playerId] += 2;
          else goldChoices[building.playerId] += building.kind === "city" ? 2 : 1;
        }
      }
      continue;
    }
    const resource = RESOURCE_FOR_TERRAIN[tile.terrain];
    if (!resource) continue;
    for (const vertexId of tile.vertices) {
      const building = structureAt(state, vertexId);
      if (building && !isBuildingConquered(state, building)) {
        if (state.extensions.includes("cities_knights") && building.kind === "city") {
          const commodity = { forest: "paper", pasture: "cloth", mountains: "coin" }[tile.terrain];
          if (commodity) { yielded[building.playerId][resource]++; commodities[building.playerId][commodity]++; }
          else yielded[building.playerId][resource] += 2;
        } else yielded[building.playerId][resource] += building.kind === "city" ? 2 : 1;
      }
    }
  }
  if (isFishermen(state)) for (const ground of state.board.fishingGrounds ?? []) if (ground.number === total) {
    for (const vertexId of ground.vertices) { const building = structureAt(state, vertexId); if (building) fishChoices[building.playerId] += building.kind === "city" ? 2 : 1; }
  }
  for (const resource of Object.keys(blankResources())) {
    const wanted = Object.values(yielded).reduce((sum, wallet) => sum + wallet[resource], 0);
    const available = state.bank[resource] ?? 19;
    if (wanted > available) {
      const entitled = state.players.filter((player) => yielded[player.id][resource] > 0);
      if (entitled.length !== 1) {
        shortages.push(`no ${resource} cards were paid because multiple players were due`);
        continue;
      }
      const player = entitled[0];
      const paid = Math.min(yielded[player.id][resource], available);
      player.resources[resource] += paid;
      received[player.id].resources[resource] += paid;
      state.bank[resource] = available - paid;
      shortages.push(`${player.name} received ${paid} of ${yielded[player.id][resource]} due ${resource}`);
      continue;
    }
    for (const player of state.players) {
      player.resources[resource] += yielded[player.id][resource];
      received[player.id].resources[resource] += yielded[player.id][resource];
    }
    state.bank[resource] = available - wanted;
  }
  for (const commodity of COMMODITIES) for (const player of state.players) {
    const requested = commodities[player.id][commodity];
    const paid = Math.min(requested, state.commodityBank[commodity] ?? 0);
    player.commodities[commodity] += paid;
    received[player.id].commodities[commodity] += paid;
    state.commodityBank[commodity] = Math.max(0, (state.commodityBank[commodity] ?? 0) - paid);
  }
  for (const player of state.players) {
    const paid = gainExplorerGold(state, player, explorerGold[player.id]);
    if (paid) note(state, `${player.name} received ${paid} gold from captured fields.`, "trade");
  }
  const receivedAny = (player) => [...Object.values(received[player.id].resources), ...Object.values(received[player.id].commodities)].some(Boolean);
  if (isExplorersPirates(state) && total !== 7) for (const player of state.players) {
    if (!Object.values(received[player.id].resources).some(Boolean) && state.coinBank > 0) { player.coins++; state.coinBank--; }
  }
  const summary = state.players.filter(receivedAny).map((player) => {
    const cards = [...Object.entries(received[player.id].resources), ...Object.entries(received[player.id].commodities)].filter(([, count]) => count).map(([type, count]) => `${count} ${type}`).join(", ");
    return `${player.name} +${cards}`;
  });
  note(state, summary.length ? `Rolled ${total}: ${summary.join(" · ")}.` : `Rolled ${total}: no resources or commodities received.`, "system");
  if (isFishermen(state)) {
    const activeIndex = state.players.findIndex((entry) => entry.id === state.currentPlayer);
    const fishOrder = [...state.players.slice(activeIndex), ...state.players.slice(0, activeIndex)];
    const fishSummary = [];
    refillFishDeck(state);
    for (const player of fishOrder) for (let count = 0; count < fishChoices[player.id]; count++) {
      const token = drawFishToken(state, player); if (token === null) break;
      fishSummary.push(player.name);
    }
    if (fishSummary.length) note(state, `Fishing produced ${fishSummary.length} token${fishSummary.length === 1 ? "" : "s"} for ${[...new Set(fishSummary)].join(", ")}.`, "trade");
  }
  if (shortages.length) note(state, `Bank shortage: ${shortages.join("; ")}.`, "warning");
  state.pendingGoldChoices = state.players.filter((player) => goldChoices[player.id] > 0).map((player) => ({
    playerId: player.id,
    count: goldChoices[player.id],
    kind: "gold",
    aqueductIfNoCard: total !== 7 && (player.progressTracks.science ?? 0) >= 3 && !receivedAny(player),
  }));
  if (state.extensions.includes("cities_knights") && total !== 7) {
    for (const player of state.players) {
      if ((player.progressTracks.science ?? 0) >= 3 && !receivedAny(player) && goldChoices[player.id] === 0) state.pendingGoldChoices.push({ playerId: player.id, count: 1, kind: "aqueduct" });
    }
  }
  if (state.pendingGoldChoices.length) { state.phase = "gold_choice"; note(state, "Choose any resource cards earned by gold fields or the Aqueduct ability.", "system"); }
}

function cardTotal(player) { return CARD_TYPES.reduce((sum, type) => sum + (player.resources[type] ?? player.commodities?.[type] ?? 0), 0); }
function setCardCount(player, type, value) {
  if (RESOURCES.includes(type)) player.resources[type] = value;
  else if (type === "coins") player.coins = value;
  else player.commodities[type] = value;
}
function getCardCount(player, type) { return RESOURCES.includes(type) ? player.resources[type] : type === "coins" ? player.coins ?? 0 : player.commodities?.[type] ?? 0; }
function getBankCount(state, type) { return RESOURCES.includes(type) ? state.bank[type] : state.commodityBank?.[type] ?? 0; }
function changeBankCount(state, type, delta) { if (RESOURCES.includes(type)) state.bank[type] += delta; else state.commodityBank[type] += delta; }
function removeCards(player, type, count) { setCardCount(player, type, getCardCount(player, type) - count); }
function addCards(player, type, count) { setCardCount(player, type, getCardCount(player, type) + count); }

function resolveBarbarianAttack(state) {
  const expansion = state.expansions.cities_knights;
  const cityCount = state.players.reduce((sum, player) => sum + player.structures.filter((building) => building.kind === "city").length + player.structures.filter((building) => building.metropolis).length, 0);
  const contributions = state.players.map((player) => ({ playerId: player.id, strength: player.knights.filter((knight) => knight.active).reduce((sum, knight) => sum + knight.strength, 0) }));
  const defenderStrength = contributions.reduce((sum, entry) => sum + entry.strength, 0);
  note(state, `The barbarians attack: ${cityCount} strength against ${defenderStrength} from active knights.`, "warning");
  if (defenderStrength < cityCount) {
    const priority = state.players.map((player, index) => ({ player, contribution: contributions.find((entry) => entry.playerId === player.id).strength, order: (index - state.players.findIndex((entry) => entry.id === state.currentPlayer) + state.players.length) % state.players.length }))
      .filter(({ player }) => player.structures.some((building) => building.kind === "city" && !building.metropolis)).sort((a, b) => a.contribution - b.contribution || a.order - b.order);
    const lowest = priority[0]?.contribution;
    for (const entry of priority.filter((candidate) => candidate.contribution === lowest)) {
      const victimCity = entry.player.structures.find((building) => building.kind === "city" && !building.metropolis);
      const hadWall = victimCity.cityWall;
      victimCity.kind = "settlement";
      victimCity.cityWall = false;
      if (hadWall) entry.player.pieces.cityWalls = Math.max(0, entry.player.pieces.cityWalls - 1);
      entry.player.pieces.cities = Math.max(0, entry.player.pieces.cities - 1);
      entry.player.pieces.settlements++;
      note(state, `${entry.player.name} lost a city to the barbarians.`, "warning");
    }
  } else {
    const highest = Math.max(...contributions.map((entry) => entry.strength));
    const winners = contributions.filter((entry) => entry.strength === highest && highest > 0);
    if (winners.length === 1) { playerById(state, winners[0].playerId).scenarioVP++; note(state, `${playerById(state, winners[0].playerId).name} earned a defense point.`, "build"); }
    else if (winners.length > 1) {
      const start = state.players.findIndex((player) => player.id === state.currentPlayer);
      const inTurnOrder = Array.from({ length: state.players.length }, (_, offset) => state.players[(start + offset) % state.players.length]);
      state.pendingDefenseRewards = inTurnOrder.filter((player) => winners.some((winner) => winner.playerId === player.id) && Object.values(state.progressDecks ?? {}).some((deck) => deck.length)).map((player) => player.id);
      note(state, state.pendingDefenseRewards.length ? "The strongest knight forces tied; each tied player may choose a progress card." : "The strongest knight forces tied, but all progress decks are empty.", "system");
    }
  }
  state.players.forEach((player) => player.knights.forEach((knight) => { knight.active = false; }));
  state.barbarianPosition = 0;
  state.barbarianAttacks++;
  if (state.barbarianAttacks === 1) {
    state.board.robber = state.board.tiles.find((tile) => tile.terrain === "desert")?.id ?? null;
    if (state.extensions.includes("seafarers")) {
      state.board.pirate = state.expansions.seafarers.pendingInitialPirate ?? state.board.tiles.find((tile) => tile.terrain === "sea")?.id ?? null;
      delete state.expansions.seafarers.pendingInitialPirate;
    }
  }
  expansion.lastAttack = { cityCount, defenderStrength, contributions };
}

function assignMetropolis(state, player, track) {
  const current = state.expansions.cities_knights.metropolises[track];
  if ((player.progressTracks[track] ?? 0) < 4 || (current && current.level >= player.progressTracks[track])) return;
  if (current?.playerId === player.id) {
    current.level = player.progressTracks[track];
    note(state, `${player.name} secured the ${track} metropolis at level ${current.level}.`, "build");
    return;
  }
  const availableCity = player.structures.find((building) => building.kind === "city" && !building.metropolis);
  if (!availableCity) throw new Error("Build a city without a metropolis before claiming this one.");
  if (current) {
    const previousPlayer = playerById(state, current.playerId);
    const previousCity = previousPlayer?.structures.find((building) => building.metropolis === track);
    if (previousCity) previousCity.metropolis = null;
  }
  availableCity.metropolis = track;
  state.expansions.cities_knights.metropolises[track] = { playerId: player.id, level: player.progressTracks[track] };
  note(state, `${player.name} claimed the ${track} metropolis.`, "build");
}

function randomCardList(player) {
  return CARD_TYPES.flatMap((type) => Array.from({ length: getCardCount(player, type) }, () => type));
}

function transferRandomCards(state, source, destination, count) {
  const moved = [];
  for (let i = 0; i < count; i++) {
    const cards = randomCardList(source);
    if (!cards.length) break;
    const type = cards[randomIndex(state, cards.length)];
    removeCards(source, type, 1); addCards(destination, type, 1); moved.push(type);
  }
  return moved;
}

function playProgressCard(state, player, action) {
  const card = player.progressCards.find((entry) => entry.name === action.cardName);
  if (!card) throw new Error("You do not have that progress card.");
  const early = card.name === "alchemy";
  if (!(["main", "paired_action"].includes(state.phase)) || (early ? (state.phase !== "main" || state.dice !== null) : (state.phase === "main" && state.dice === null))) throw new Error(early ? "Play Alchemy before rolling." : "Roll before playing a progress card.");
  const remove = () => { player.progressCards.splice(player.progressCards.indexOf(card), 1); };
  if (state.phase !== "main" || (early ? state.dice !== null : state.dice === null)) throw new Error(early ? "Play Alchemy before rolling." : "Roll before playing a progress card.");
  const requireCity = () => { if (!player.structures.some((building) => building.kind === "city")) throw new Error("You need a city to make a city improvement."); };
  const improve = (track, free = false) => {
    const commodity = IMPROVEMENT_COMMODITY[track];
    if (!commodity) throw new Error("Choose an improvement track.");
    requireCity();
    const level = player.progressTracks[track] ?? 0; const nextLevel = level + 1;
    if (level >= 5) throw new Error("That city improvement track is complete.");
    const metropolis = state.expansions.cities_knights.metropolises[track];
    if (nextLevel >= 4 && metropolis?.playerId !== player.id && !player.structures.some((building) => building.kind === "city" && !building.metropolis)) throw new Error("Have an available city before reaching a metropolis level.");
    const cost = Math.max(0, nextLevel - (free ? 1 : 0));
    if (player.commodities[commodity] < cost) throw new Error(`This improvement costs ${cost} ${commodity}.`);
    player.commodities[commodity] -= cost; state.commodityBank[commodity] += cost;
    player.progressTracks[track] = nextLevel; assignMetropolis(state, player, track);
  };
  const buildWall = (vertexId, free = false) => {
    const city = player.structures.find((building) => building.vertex === Number(vertexId) && building.kind === "city" && !building.cityWall);
    if (!city) throw new Error("Choose one of your cities without a wall.");
    if (player.pieces.cityWalls >= 3) throw new Error("You can build no more than three city walls.");
    if (!free && player.resources.brick < 2) throw new Error("A city wall costs two brick.");
    if (!free) pay(state, player, { brick: 2 });
    city.cityWall = true; player.pieces.cityWalls++;
  };
  switch (card.name) {
    case "alchemy": {
      const total = Number(action.total);
      if (!Number.isInteger(total) || total < 2 || total > 12) throw new Error("Choose a dice total from 2 to 12.");
      state.forcedDiceTotal = total; note(state, `${player.name} prepared Alchemy for a ${total}.`, "build"); break;
    }
    case "crane": improve(action.track, true); note(state, `${player.name} used a Crane to improve ${action.track}.`, "build"); break;
    case "engineering": buildWall(action.vertexId, true); note(state, `${player.name} built a free city wall.`, "build"); break;
    case "invention": {
      const first = state.board.tiles[Number(action.fromTile)]; const second = state.board.tiles[Number(action.toTile)];
      if (!first || !second || first.id === second.id || [2, 6, 8, 12].includes(first.number) || [2, 6, 8, 12].includes(second.number) || first.number == null || second.number == null) throw new Error("Choose two different numbered land hexes; 2, 6, 8, and 12 cannot move.");
      [first.number, second.number] = [second.number, first.number]; note(state, `${player.name} swapped two number tokens.`, "build"); break;
    }
    case "irrigation":
    case "mining": {
      const terrain = card.name === "irrigation" ? "fields" : "mountains"; const resource = card.name === "irrigation" ? "wheat" : "ore";
      const tileIds = new Set(player.structures.flatMap((building) => state.board.vertices[building.vertex].tiles).filter((tileId) => state.board.tiles[tileId].terrain === terrain));
      const gained = Math.min(tileIds.size * 2, state.bank[resource]);
      player.resources[resource] += gained; state.bank[resource] -= gained; note(state, `${player.name} collected ${gained} ${resource} from ${card.name}.`, "trade"); break;
    }
    case "medicine": {
      const building = player.structures.find((entry) => entry.vertex === Number(action.vertexId) && entry.kind === "settlement");
      if (!building || player.pieces.cities >= 4) throw new Error("Choose one of your settlements to upgrade.");
      if (player.resources.wheat < 1 || player.resources.ore < 2) throw new Error("Medicine costs one grain and two ore.");
      pay(state, player, { wheat: 1, ore: 2 }); building.kind = "city"; player.pieces.cities++; player.pieces.settlements--;
      note(state, `${player.name} upgraded a settlement with Medicine.`, "build"); break;
    }
    case "road_building": state.freeRoads += 2; note(state, `${player.name} may build two roads or ships for free.`, "build"); break;
    case "smithing": {
      const vertices = [...new Set((action.vertexIds ?? [action.vertexId]).map(Number))].filter(Number.isInteger).slice(0, 2);
      if (!vertices.length) throw new Error("Choose up to two knights to promote.");
      for (const vertexId of vertices) {
        const knight = player.knights.find((entry) => entry.vertex === vertexId);
        if (!knight || knight.strength >= 3 || (knight.strength === 2 && player.progressTracks.politics < 3) || player.knights.filter((entry) => entry.strength === knight.strength + 1).length >= 2) continue;
        knight.strength++;
      }
      player.knightPromotedTurn = state.turn; note(state, `${player.name} used Smithing to promote knights.`, "build"); break;
    }
    case "commercial_harbor": {
      const target = playerById(state, Number(action.targetId)); const resource = action.resource; const commodity = action.commodity;
      if (!target || target.id === player.id || !RESOURCES.includes(resource) || !COMMODITIES.includes(commodity) || player.resources[resource] < 1 || target.commodities[commodity] < 1) throw new Error("Choose an opponent with a commodity and one resource to exchange.");
      player.resources[resource]--; target.resources[resource]++; target.commodities[commodity]--; player.commodities[commodity]++;
      note(state, `${player.name} exchanged a resource for a commodity using Commercial Harbor.`, "trade"); break;
    }
    case "guild_dues":
    case "espionage": {
      const target = playerById(state, Number(action.targetId));
      if (!target || target.id === player.id || (card.name === "guild_dues" ? target.points <= player.points : !target.progressCards.some((entry) => !["printing", "constitution"].includes(entry.name)))) throw new Error("Choose an eligible opponent.");
      if (card.name === "guild_dues") transferRandomCards(state, target, player, 2);
      else {
        const cards = target.progressCards.filter((entry) => !["printing", "constitution"].includes(entry.name));
        const stolen = cards[randomIndex(state, cards.length)];
        target.progressCards.splice(target.progressCards.indexOf(stolen), 1); player.progressCards.push(structuredClone(stolen));
      }
      note(state, `${player.name} used ${card.name.replaceAll("_", " ")} on ${target.name}.`, "trade"); break;
    }
    case "merchant": {
      const tile = state.board.tiles[Number(action.tileId)];
      if (!tile || !RESOURCE_FOR_TERRAIN[tile.terrain] || !player.structures.some((building) => state.board.vertices[building.vertex].tiles.includes(tile.id))) throw new Error("Place the merchant on a resource hex next to one of your buildings.");
      state.expansions.cities_knights.merchant = { playerId: player.id, tileId: tile.id, resource: RESOURCE_FOR_TERRAIN[tile.terrain] };
      note(state, `${player.name} controls the merchant.`, "build"); break;
    }
    case "merchant_fleet": {
      const type = action.cardType;
      if (![...RESOURCES, ...COMMODITIES].includes(type)) throw new Error("Choose a resource or commodity for Merchant Fleet.");
      state.expansions.cities_knights.merchantFleet = { playerId: player.id, type, turn: state.turn }; break;
    }
    case "resource_monopoly":
    case "trade_monopoly": {
      const type = card.name === "resource_monopoly" ? action.resource : action.commodity;
      const types = card.name === "resource_monopoly" ? RESOURCES : COMMODITIES;
      if (!types.includes(type)) throw new Error("Choose the kind of card to collect.");
      for (const other of state.players) if (other.id !== player.id) {
        const amount = Math.min(card.name === "resource_monopoly" ? 2 : 1, getCardCount(other, type));
        removeCards(other, type, amount); addCards(player, type, amount);
      }
      note(state, `${player.name} played ${card.name.replaceAll("_", " ")}.`, "trade"); break;
    }
    case "encouragement":
      player.knights.forEach((knight) => { knight.active = true; knight.activatedTurn = state.turn; });
      note(state, `${player.name} activated all their knights for free.`, "build"); break;
    case "diplomacy": {
      const edgeId = Number(action.edgeId); const edge = state.board.edges[edgeId];
      const owner = state.players.find((entry) => entry.roads.includes(edgeId) || entry.ships.some((ship) => ship.edge === edgeId));
      if (!edge || !owner) throw new Error("Choose an occupied road or ship edge.");
      const open = [edge.a, edge.b].some((vertexId) => !owner.structures.some((building) => building.vertex === vertexId) && !owner.knights.some((knight) => knight.vertex === vertexId) && !owner.roads.some((id) => state.board.edges[id].a === vertexId || state.board.edges[id].b === vertexId) && !owner.ships.some((ship) => ship.edge !== edgeId && [state.board.edges[ship.edge].a, state.board.edges[ship.edge].b].includes(vertexId)));
      if (!open) throw new Error("Choose an open edge at the end of a route.");
      if (owner.roads.includes(edgeId)) { owner.roads = owner.roads.filter((id) => id !== edgeId); owner.pieces.roads--; if (owner.id === player.id) state.freeRoads++; }
      else { owner.ships = owner.ships.filter((ship) => ship.edge !== edgeId); owner.pieces.ships = owner.ships.length; if (owner.id === player.id) state.freeRoads++; }
      updateAwards(state); note(state, `${player.name} used Diplomacy to remove an open route.`, "build"); break;
    }
    case "intrigue": {
      const vertexId = Number(action.vertexId); const owner = state.players.find((entry) => entry.id !== player.id && entry.knights.some((knight) => knight.vertex === vertexId));
      if (!owner || !player.roads.some((edgeId) => [state.board.edges[edgeId].a, state.board.edges[edgeId].b].includes(vertexId))) throw new Error("Choose an opponent knight beside one of your roads.");
      const knight = owner.knights.find((entry) => entry.vertex === vertexId); owner.knights.splice(owner.knights.indexOf(knight), 1); owner.pieces.knights++;
      note(state, `${player.name} displaced an opponent knight with Intrigue.`, "warning"); break;
    }
    case "sabotage": {
      for (const target of state.players.filter((entry) => entry.id !== player.id && entry.points >= player.points)) {
        let discard = Math.floor(cardTotal(target) / 2);
        while (discard > 0) { const cards = randomCardList(target); if (!cards.length) break; const type = cards[randomIndex(state, cards.length)]; removeCards(target, type, 1); state.bank[type] !== undefined ? state.bank[type]++ : state.commodityBank[type]++; discard--; }
      }
      note(state, `${player.name} played Sabotage.`, "warning"); break;
    }
    case "taxation": {
      const tileId = Number(action.tileId); const tile = state.board.tiles[tileId];
      if (!tile || !state.barbarianAttacks || tile.terrain === "sea" || tile.id === state.board.robber) throw new Error("Choose a new land hex for the active robber.");
      state.board.robber = tileId;
      for (const targetId of new Set(tile.vertices.map((vertexId) => structureAt(state, vertexId)?.playerId).filter((id) => id !== undefined && id !== player.id))) transferRandomCards(state, playerById(state, targetId), player, 1);
      note(state, `${player.name} moved the robber using Taxation.`, "warning"); break;
    }
    case "treason": {
      const vertexId = Number(action.vertexId); const target = state.players.find((entry) => entry.id !== player.id && entry.knights.some((knight) => knight.vertex === vertexId));
      if (!target) throw new Error("Choose an opponent knight to remove.");
      const knight = target.knights.find((entry) => entry.vertex === vertexId); target.knights.splice(target.knights.indexOf(knight), 1); target.pieces.knights++;
      if (legalKnightVertices(state, player.id).includes(vertexId) && player.pieces.knights > 0 && player.knights.filter((entry) => entry.strength === knight.strength).length < 2) { player.knights.push({ vertex: vertexId, strength: knight.strength, active: knight.active, builtTurn: state.turn }); player.pieces.knights--; }
      note(state, `${player.name} played Treason against ${target.name}.`, "warning"); break;
    }
    case "wedding":
      for (const target of state.players.filter((entry) => entry.id !== player.id && entry.points > player.points)) transferRandomCards(state, target, player, 2);
      note(state, `${player.name} played Wedding.`, "trade"); break;
    default: throw new Error("That progress card is not implemented yet.");
  }
  remove();
  const deck = state.progressDecks[card.track];
  if (deck) deck.unshift(card.name);
  checkVictory(state);
}

function resolveCitiesKnightsEvent(state, eventDie, redDie) {
  state.eventDie = eventDie;
  if (eventDie === "ship") {
    state.barbarianPosition++;
    if (state.barbarianPosition >= 7) resolveBarbarianAttack(state);
    return;
  }
  const start = state.players.findIndex((player) => player.id === state.currentPlayer);
  const ordered = Array.from({ length: state.players.length }, (_, offset) => state.players[(start + offset) % state.players.length]);
  for (const player of ordered) {
    if ((player.progressTracks[eventDie] ?? 0) < redDie) continue;
    const deck = state.progressDecks[eventDie];
    if (!deck?.length) continue;
    const name = deck.pop();
    if (["printing", "constitution"].includes(name)) {
      player.scenarioVP++; note(state, `${player.name} gained a hidden progress point.`, "build");
      if (player.id === state.currentPlayer) checkVictory(state);
    } else {
      player.progressCards.push({ name, track: eventDie, turn: state.turn });
      if (player.id !== state.currentPlayer && player.progressCards.length > 4) state.pendingProgressDiscards.push(player.id);
    }
    note(state, `${player.name} drew a ${eventDie} progress card.`, "system");
    if (state.gameOver) break;
  }
}

function finishRolledDice(state, total, playerId) {
  if (state.gameOver) return;
  state.dice = total; state.lastRoll = total; state.previousDice.push(total); state.previousDice = state.previousDice.slice(-8);
  if (total === 7) {
    state.pendingDiscards = state.players.filter((player) => cardTotal(player) > state.settings.discardLimit + (state.extensions.includes("cities_knights") ? player.pieces.cityWalls * 2 : 0)).map((player) => ({ playerId: player.id, count: Math.floor(cardTotal(player) / 2) }));
    state.robberOwner = playerId; state.robberMovement = "roll";
    if (state.pendingDiscards.length) { state.phase = "discard"; note(state, "A 7! Players with more than the discard limit must discard half their cards.", "warning"); }
    else if (isBarbarianAttack(state)) {
      const victims = state.players.filter((player) => player.id !== playerId && Object.values(player.resources).some((count) => count > 0)).map((player) => player.id);
      state.pendingRobberVictims = victims; state.robberOwner = playerId; state.robberMovement = "barbarian_seven"; state.returnPhase = "main"; state.returnDice = 7;
      if (victims.length) { state.phase = "steal"; note(state, "A 7! Choose a player with resource cards to lose one at random.", "warning"); }
      else { state.phase = "main"; note(state, "A 7! No opponent has a resource card to steal.", "system"); }
    }
    else if (isExplorersPirates(state) && epHasLairs(state) && legalExplorerPirateTiles(state).length) { state.phase = "ep_pirate_move"; note(state, "Discards are complete. Activate your pirate ship on a remote sea hex.", "warning"); }
    else if (isExplorersPirates(state)) { state.phase = "main"; note(state, "Discards are complete; this Explorers & Pirates mission has no robber.", "system"); }
    else if (state.extensions.includes("cities_knights") && !state.barbarianAttacks) { state.phase = "main"; note(state, "The robber is inactive until the first barbarian attack.", "system"); }
    else { state.phase = "move_robber"; }
  } else { state.phase = "main"; production(state, total); }
}

function resumePendingRoll(state) {
  const pending = state.pendingRollResolution;
  if (!pending) return;
  state.pendingRollResolution = null;
  if (state.pendingDefenseRewards.length) state.phase = "progress_choice";
  else if (state.pendingProgressDiscards.length) state.phase = "progress_discard";
  else finishRolledDice(state, pending.total, pending.playerId);
}

function expireTradeOffers(state, previousPlayer) {
  state.offers = state.offers.filter((offer) => {
    if (Number.isInteger(offer.expiresTurn)) return offer.expiresTurn > state.turn;
    return offer.from !== previousPlayer;
  });
}

function nextPlayer(state) {
  const previousPlayer = state.currentPlayer;
  if (state.expansions.cities_knights?.merchantFleet?.playerId === previousPlayer) state.expansions.cities_knights.merchantFleet = null;
  const previousIndex = state.players.findIndex((player) => player.id === state.currentPlayer);
  const nextTurnPlayer = state.players[(previousIndex + 1) % state.players.length].id;
  state.turn++;
  const previousEntry = playerById(state, previousPlayer);
  if (previousEntry) { previousEntry.coinsUsedThisTurn = 0; previousEntry.builtThisActionPhase = false; }
  state.round = Math.floor(state.turn / state.players.length);
  if ((state.players.length === 5 || state.players.length === 6) && !isExplorersPirates(state)) {
    const pairedPlayer = state.players[(previousIndex + 3) % state.players.length].id;
    const pairedEntry = playerById(state, pairedPlayer);
    if (pairedEntry) pairedEntry.coinsUsedThisTurn = 0;
    state.betweenNextPlayer = nextTurnPlayer;
    state.currentPlayer = pairedPlayer;
    state.phase = "paired_action";
    state.dice = null; state.usedDevelopment = false; state.freeRoads = 0;
    expireTradeOffers(state, previousPlayer);
    note(state, `${state.players.find((player) => player.id === pairedPlayer)?.name ?? "The paired player"} may now build and trade with the bank.`, "system");
    return;
  }
  if (state.players.length > 6) {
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
    expireTradeOffers(state, previousPlayer);
    note(state, state.betweenBuildMode === "single" ? "7–8 seat table: each player may build one item between turns, or pass." : "Special building phase: players may spend resources before the next turn.", "system");
    return;
  }
  state.currentPlayer = nextTurnPlayer;
  state.phase = "main"; state.dice = null; state.usedDevelopment = false; state.freeRoads = 0;
  const nextEntry = playerById(state, nextTurnPlayer);
  if (isExplorersPirates(state)) { if (nextEntry) nextEntry.movingShipEdge = null; const swiftVoyage = nextEntry ? Math.min(2, epAbilityCount(state, nextEntry.id, "swift_voyage")) : 0; for (const ship of nextEntry?.ships ?? []) ship.movementLeft = 4 + swiftVoyage; }
  expireTradeOffers(state, previousPlayer);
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

function finishPairedAction(state, playerId) {
  state.offers = state.offers.filter((offer) => offer.from !== playerId);
  state.phase = "main";
  state.currentPlayer = state.betweenNextPlayer;
  state.dice = null; state.usedDevelopment = false; state.freeRoads = 0;
  note(state, `${currentPlayer(state)?.name ?? "The next player"} begins a turn.`, "system");
}

function endTurn(state) {
  nextPlayer(state);
  if (isClothForCatan(state)) {
    const emptyVillages = Object.values(state.expansions.seafarers.villages ?? {}).filter((village) => village.cloth === 0).length;
    if (emptyVillages >= 5) {
      recalculatePoints(state);
      const ranked = [...state.players].sort((a, b) => b.points - a.points || (b.cloth ?? 0) - (a.cloth ?? 0));
      const winner = ranked[0];
      state.gameOver = { playerId: winner.id, points: winner.points, reason: "five villages depleted" };
      state.phase = "finished";
      note(state, winner.name + " wins: at least five villages ran out of cloth; cloth broke any score tie.", "system");
      return;
    }
  }
  checkVictory(state);
}

function wonderRequirementMet(state, player, wonder) {
  const cities = player.structures.filter((building) => building.kind === "city");
  const hasMarkerBuilding = (marker) => player.structures.some((building) => state.board.vertices[building.vertex]?.wonderMarkers?.includes(marker));
  if (wonder.id === "grand_castle") return cities.length >= 1 && player.points >= 6;
  if (wonder.id === "great_bridge") return hasMarkerBuilding("great_bridge");
  if (wonder.id === "great_wall") return hasMarkerBuilding("great_wall");
  if (wonder.id === "grand_theater") return cities.length >= 2;
  if (wonder.id === "grand_monument") {
    const portEdges = new Set((state.board.ports ?? []).map((port) => port.edge));
    const cityAtPort = cities.some((building) => state.board.vertices[building.vertex]?.edges.some((edgeId) => portEdges.has(edgeId)));
    return cityAtPort && roadLength(state, player) >= 5;
  }
  return false;
}

export function getWonderChoices(state, playerId) {
  if (!isWondersOfCatan(state) || !state.expansions.seafarers?.wonders) return [];
  const player = playerById(state, playerId);
  if (!player) return [];
  return WONDER_DEFINITIONS.map((wonder) => {
    const claimedBy = state.expansions.seafarers.wonders.claimed[wonder.id] ?? null;
    const ownWonder = player.wonder?.id === wonder.id;
    const eligible = !player.wonder && claimedBy === null && wonderRequirementMet(state, player, wonder);
    return { ...wonder, claimedBy, level: ownWonder ? player.wonder.level : 0, eligible,
      canStart: eligible && hasResources(player, wonder.cost),
      canBuildLevel: ownWonder && player.wonder.level < 4 && hasResources(player, wonder.cost) };
  });
}

function checkVictory(state) {
  updateAwards(state);
  if (isWondersOfCatan(state)) {
    const active = playerById(state, state.currentPlayer);
    let winner = null;
    let winningPoints = 0;
    if (active && state.teams) {
      const teamMembers = state.players.filter((entry) => entry.team === active.team);
      const rivalTeams = [...new Set(state.players.map((entry) => entry.team).filter((team) => team !== active.team))];
      const activeLevel = Math.max(0, ...teamMembers.map((entry) => entry.wonder?.level ?? 0));
      const rivalLevel = Math.max(0, ...state.players.filter((entry) => entry.team !== active.team).map((entry) => entry.wonder?.level ?? 0));
      const teamScore = teamMembers.reduce((sum, entry) => sum + entry.points, 0);
      if (teamMembers.some((entry) => (entry.wonder?.level ?? 0) >= 4)
        || activeLevel > rivalLevel && teamScore >= Number(state.settings.target || 10)) {
        winner = active;
        winningPoints = teamScore;
      }
    } else if (active) {
      const activeLevel = active.wonder?.level ?? 0;
      const rivalLevel = Math.max(0, ...state.players.filter((entry) => entry.id !== active.id).map((entry) => entry.wonder?.level ?? 0));
      if (activeLevel >= 4 || activeLevel > rivalLevel && active.points >= Number(state.settings.target || 10)) {
        winner = active;
        winningPoints = active.points;
      }
    }
    if (!winner) return;
    state.gameOver = { playerId: winner.id, team: winner.team, points: winningPoints };
    state.phase = "finished";
    note(state, state.teams ? `Team ${winner.team + 1} wins the Wonder race with ${winningPoints} points!` : `${winner.name} wins the Wonder race!`, "system");
    return;
  }
  let winner;
  let winningPoints = 0;
  if (state.teams) {
    const teamScores = new Map();
    for (const player of state.players) teamScores.set(player.team, (teamScores.get(player.team) ?? 0) + player.points);
    const teamBoot = (team) => state.players.some((player) => player.team === team && player.oldBoot);
    const winningTeam = [...teamScores.entries()].find(([team, points]) => points >= Number(state.settings.target || 10) + Number(teamBoot(team)));
    if (winningTeam) { winner = state.players.find((player) => player.team === winningTeam[0]); winningPoints = winningTeam[1]; }
  } else {
    winner = state.players.find((player) => player.points >= Number(state.settings.target || 10) + Number(player.oldBoot));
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

function finishSetup(state) {
  state.phase = "main"; state.turn = 0; state.round = 0; state.currentPlayer = state.players[0].id;
  note(state, "Setup is complete. Roll to begin the game.", "system");
}

function placeSettlement(state, player, vertexId, setup) {
  if (!legalVertices(state, player.id, setup).includes(vertexId)) throw new Error("That settlement spot is not legal.");
  const setupHarbor = setup && isExplorersPirates(state) && state.setupIndex < state.players.length;
  const setupCity = setup && !isExplorersPirates(state) && !isClothForCatan(state) && (state.extensions.includes("cities_knights") || isBarbarianAttack(state)) && state.setupIndex >= state.players.length;
  if (setupCity ? player.pieces.cities >= 4 : player.pieces.settlements >= 5) throw new Error(setupCity ? "You have used all four city pieces." : "You have used all five settlement pieces.");
  if (!setup) pay(state, player, COSTS.settlement);
  const kind = setupCity ? "city" : setupHarbor ? "harbor" : "settlement";
  player.structures.push({ vertex: vertexId, kind, ...(kind === "harbor" ? { cargo: emptyEpCargo() } : {}) });
  if (!setup) placePendingForgottenPorts(state, player);
  refreshClothLinks(state, player);
  if (!setup && isMerchantTrains(state) && ["main", "paired_action"].includes(state.phase)) player.builtThisActionPhase = true;
  if (kind === "city") player.pieces.cities++;
  else if (kind === "harbor") player.pieces.harbors++;
  else player.pieces.settlements++;
  if (setup) {
    state.setupVerticesByPlayer ??= {};
    state.setupVerticesByPlayer[player.id] ??= {};
    if (setupHarbor) state.setupVerticesByPlayer[player.id].harborVertex = vertexId;
    else if (isExplorersPirates(state)) state.setupVerticesByPlayer[player.id].settlementVertex = vertexId;
    if (state.extensions.includes("seafarers")) {
      player.discoveredIslands ??= [];
      for (const islandId of new Set(state.board.vertices[vertexId].tiles.map((tileId) => state.board.tiles[tileId]).filter((tile) => tile.terrain !== "sea" && tile.islandId).map((tile) => tile.islandId))) {
        if (!player.discoveredIslands.includes(islandId)) player.discoveredIslands.push(islandId);
      }
    }
  }
  if (isRivers(state) && state.board.riverVertices?.includes(vertexId)) addRiverCoins(state, player, 1);
  const scenario = state.settings.seafarersScenario;
  const discoveryScoring = ["heading_new_shores", "four_islands", "through_desert", "new_world", "wonders_of_catan"].includes(scenario);
  if (!setup && state.extensions.includes("seafarers") && discoveryScoring) {
    player.discoveredIslands ??= [];
    const islands = [...new Set(state.board.vertices[vertexId].tiles.map((tileId) => state.board.tiles[tileId]).filter((tile) => tile.terrain !== "sea" && tile.islandId).map((tile) => tile.islandId))];
    const points = ["new_world", "wonders_of_catan"].includes(scenario) ? 1 : 2;
    for (const islandId of islands) if (!player.discoveredIslands.includes(islandId)) {
      player.discoveredIslands.push(islandId); player.scenarioVP = (player.scenarioVP ?? 0) + points;
      note(state, player.name + " founded a settlement on " + islandId + " for " + points + " discovery point" + (points === 1 ? "" : "s") + ".", "build");
    }
  }
  if (!setup && isCaravans(state)) player.caravanDue = true;
    const resourceSetupIndex = isClothForCatan(state) ? state.players.length * 2 : state.players.length;
    if (setup && state.setupIndex >= resourceSetupIndex) {
    for (const tileId of state.board.vertices[vertexId].tiles) {
      const resource = RESOURCE_FOR_TERRAIN[state.board.tiles[tileId].terrain];
      if (resource && state.bank[resource] > 0) { player.resources[resource]++; state.bank[resource]--; }
    }
    if (isFishermen(state)) {
      const touchesFish = (state.board.vertices[vertexId].tiles ?? []).some((tileId) => state.board.tiles[tileId].terrain === "lake") || (state.board.fishingGrounds ?? []).some((ground) => ground.vertices.includes(vertexId));
      if (touchesFish) drawFishToken(state, player);
    }
  }
  note(state, `${player.name} placed a ${setupCity ? "city" : setupHarbor ? "harbor settlement" : "settlement"}.`, "build");
  updateAwards(state);
  if (!setup && isBarbarianAttack(state)) runCoastalBarbarianAttack(state);
}

function discoverSeafarersFogAtEdge(state, player, edgeId) {
  if (state.settings.seafarersScenario !== "fog_islands") return;
  const tile = (state.board.edges[edgeId]?.tiles ?? []).map((tileId) => state.board.tiles[tileId]).find((candidate) => candidate?.fogHidden);
  if (!tile) return;
  const terrain = tile.fogTerrain;
  tile.terrain = terrain;
  tile.number = terrain === "sea" ? null : tile.fogNumber;
  tile.fogHidden = false;
  tile.fogRevealed = true;
  delete tile.fogTerrain;
  delete tile.fogNumber;
  if (terrain !== "sea") {
    const joinedIslands = [...new Set(tile.edges.flatMap((adjacentEdgeId) => state.board.edges[adjacentEdgeId].tiles)
      .filter((tileId) => tileId !== tile.id)
      .map((tileId) => state.board.tiles[tileId])
      .filter((other) => other.terrain !== "sea" && other.islandId)
      .map((other) => other.islandId))];
    const islandId = joinedIslands.includes("home") ? "home" : joinedIslands[0] ?? `fog-island-${tile.id}`;
    tile.islandId = islandId;
    tile.homeIsland = islandId === "home";
    for (const mergedId of joinedIslands.slice(1)) {
      for (const other of state.board.tiles) if (other.islandId === mergedId) { other.islandId = islandId; other.homeIsland = islandId === "home"; }
      for (const entry of state.players) {
        if (entry.discoveredIslands?.includes(mergedId) && !entry.discoveredIslands.includes(islandId)) entry.discoveredIslands.push(islandId);
        entry.discoveredIslands = (entry.discoveredIslands ?? []).filter((found) => found !== mergedId);
      }
    }
    const resourceOptions = terrain === "gold_fields" ? RESOURCES.filter((resource) => state.bank[resource] > 0) : [RESOURCE_FOR_TERRAIN[terrain]].filter((resource) => resource && state.bank[resource] > 0);
    if (resourceOptions.length) {
      const resource = resourceOptions[randomIndex(state, resourceOptions.length)];
      player.resources[resource]++;
      state.bank[resource]--;
      note(state, `${player.name} explored a ${terrain.replaceAll("_", " ")} tile and gained 1 ${RESOURCE_LABELS[resource]}.`, "build");
    } else note(state, `${player.name} explored a ${terrain.replaceAll("_", " ")} tile; the resource bank is empty.`, "system");
  } else note(state, `${player.name} explored a sea hex.`, "system");
}


function refreshClothLinks(state, player) {
  if (!isClothForCatan(state)) return;
  const expansion = state.expansions.seafarers;
  const routeEdges = new Set([...(player.roads ?? []), ...(player.ships ?? []).map((ship) => ship.edge)]);
  const reached = new Set(player.structures.map((building) => building.vertex));
  let changed = true;
  while (changed) {
    changed = false;
    for (const edgeId of routeEdges) {
      const edge = state.board.edges[edgeId];
      if (!edge) continue;
      for (const from of [edge.a, edge.b]) if (reached.has(from)) {
        const to = edge.a === from ? edge.b : edge.a;
        const blocker = structureAt(state, to);
        if (blocker && blocker.playerId !== player.id) continue;
        if (!reached.has(to)) { reached.add(to); changed = true; }
      }
    }
  }
  for (const tile of state.board.tiles.filter((entry) => entry.feature === "cloth_village")) {
    expansion.villageLinks[player.id] ??= {};
    if (expansion.villageLinks[player.id][tile.id]) continue;
    const linked = tile.edges.some((edgeId) => routeEdges.has(edgeId) && [state.board.edges[edgeId].a, state.board.edges[edgeId].b].some((vertexId) => reached.has(vertexId)));
    if (!linked) continue;
    expansion.villageLinks[player.id][tile.id] = true;
    const village = expansion.villages[tile.id];
    if (village.cloth > 0) village.cloth--;
    else if (expansion.generalCloth > 0) expansion.generalCloth--;
    else continue;
    player.cloth = (player.cloth ?? 0) + 1;
    note(state, player.name + " established a village trade tie and gained 1 cloth.", "build");
  }
}

function validForgottenPortEdges(state, player) {
  return state.board.edges.filter((edge) => {
    if (!edge.tiles.some((tileId) => state.board.tiles[tileId].terrain === "sea")) return false;
    if (![edge.a, edge.b].some((vertexId) => player.structures.some((building) => building.vertex === vertexId))) return false;
    return !(state.board.ports ?? []).some((port) => {
      const other = state.board.edges[port.edge];
      return other && [edge.a, edge.b].some((vertexId) => vertexId === other.a || vertexId === other.b);
    });
  });
}

function placePendingForgottenPorts(state, player) {
  const expansion = state.expansions.seafarers;
  const pending = expansion?.pendingPorts?.[player.id] ?? [];
  while (pending.length) {
    const edge = validForgottenPortEdges(state, player)[0];
    if (!edge) break;
    const port = pending.shift();
    state.board.ports.push({ edge: edge.id, ratio: port.resource ? 2 : 3, resource: port.resource });
    note(state, player.name + " placed a discovered " + (port.resource ? RESOURCE_LABELS[port.resource] : "general") + " port. It is ready to trade.", "build");
  }
}

function resolveForgottenTribeReward(state, player, edgeId) {
  const expansion = state.expansions.seafarers;
  if (state.settings.seafarersScenario !== "forgotten_tribe" || !expansion) return;
  if (["setup_settlement", "setup_road", "setup_ship"].includes(state.phase)) return;
  const reward = expansion.edgeRewards?.[edgeId];
  if (!reward) return;
  delete expansion.edgeRewards[edgeId];
  if (reward.kind === "vp") {
    player.scenarioVP = (player.scenarioVP ?? 0) + 1;
    recalculatePoints(state);
    note(state, player.name + " found a Forgotten Tribe victory point.", "build");
  } else if (reward.kind === "development") {
    if (!state.devDeck.length) { expansion.edgeRewards[edgeId] = reward; return; }
    const type = state.devDeck.pop();
    player.development.push({ type, boughtTurn: state.turn });
    recalculatePoints(state);
    note(state, player.name + " found a development card among the Forgotten Tribe. It counts as bought this turn.", "build");
  } else if (reward.kind === "port") {
    expansion.pendingPorts[player.id] ??= [];
    expansion.pendingPorts[player.id].push({ resource: reward.resource });
    const before = expansion.pendingPorts[player.id].length;
    placePendingForgottenPorts(state, player);
    if (expansion.pendingPorts[player.id].length === before) note(state, player.name + " found a port and will place it when a valid coastal settlement edge is available.", "build");
  }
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
  refreshClothLinks(state, player);
  if (isRivers(state) && state.board.riverEdges?.includes(edgeId)) addRiverCoins(state, player, 1);
  if (state.freeRoads > 0) state.freeRoads--;
  discoverSeafarersFogAtEdge(state, player, edgeId);
  refreshClothLinks(state, player);
  note(state, `${player.name} built a road.`, "build"); updateAwards(state);
}

function placeBridge(state, player, edgeId) {
  if (!isRivers(state) || !legalBridges(state, player.id).includes(edgeId)) throw new Error("Choose an open bridge site connected to your road or building network.");
  if (!canPay(player, "bridge")) throw new Error("A bridge costs two brick and one lumber.");
  pay(state, player, COSTS.bridge);
  player.bridges.push(edgeId); player.pieces.bridges--;
  addRiverCoins(state, player, 3);
  note(state, `${player.name} built a bridge and earned 3 gold.`, "build"); updateAwards(state);
}

function placeExplorerStarterShip(state, player, vertexId, edgeId) {
  if (!state.board.vertices[vertexId]?.edges.includes(edgeId) || !edgeHasSea(state, edgeId)
    || state.players.reduce((count, entry) => count + entry.ships.filter((ship) => ship.edge === edgeId).length, 0) >= 2) throw new Error("Choose an open sea route beside your harbor settlement.");
  player.ships.push({ edge: edgeId, builtTurn: -1, movementLeft: 4, cargo: { settler: true, crews: 0, fish: 0, spices: 0 } });
  player.pieces.ships = player.ships.length;
  player.pieces.settlers = Math.max(0, player.pieces.settlers - 1);
  note(state, `${player.name} received a starting settler ship beside the harbor settlement.`, "build");
}

function placeShip(state, player, edgeId, replaceEdgeId = null) {
  if (!state.extensions.includes("seafarers") && !isExplorersPirates(state)) throw new Error("Ships are part of a seafaring expansion.");
  if (isExplorersPirates(state) && player.pieces.ships >= 3) {
    const oldIndex = player.ships.findIndex((ship) => ship.edge === replaceEdgeId);
    if (oldIndex < 0 || !legalShips(state, player.id, replaceEdgeId).includes(edgeId)) throw new Error("All three ships are in play. Choose one of your ships to return before building its replacement beside a harbor.");
    const [removed] = player.ships.splice(oldIndex, 1);
    if (removed.cargo?.settler) player.pieces.settlers++;
    player.pieces.ships = player.ships.length;
    note(state, `${player.name} returned a ship to supply to build a replacement.`);
  } else if (replaceEdgeId !== null && replaceEdgeId !== undefined) throw new Error("Choose a ship to replace only when all three Explorers & Pirates ships are in play.");
  if (!legalShips(state, player.id).includes(edgeId)) throw new Error(isExplorersPirates(state) ? "Build ships on an open sea route beside one of your harbor settlements." : "A ship must connect to your roadstead and occupy an open sea edge.");
  if (state.freeRoads <= 0) {
    if (!canPay(player, "ship")) throw new Error("A ship costs one lumber and one wool.");
    pay(state, player, COSTS.ship);
  }
  player.ships.push({ edge: edgeId, builtTurn: state.turn, movementLeft: isExplorersPirates(state) ? 4 : undefined, cargo: isExplorersPirates(state) ? { settler: false, crews: 0, fish: 0, spices: 0 } : undefined });
  player.pieces.ships = player.ships.length;
  if (state.freeRoads > 0) state.freeRoads--;
  discoverSeafarersFogAtEdge(state, player, edgeId);
  resolveForgottenTribeReward(state, player, edgeId);
  refreshClothLinks(state, player);
  note(state, `${player.name} launched a ship.`, "build"); updateAwards(state);
}

function discardCards(state, player, selection) {
  const total = cardTotal(player);
  const limit = state.settings.discardLimit + (state.extensions.includes("cities_knights") ? player.pieces.cityWalls * 2 : 0);
  if (total > limit) {
    const count = Math.floor(total / 2);
    const sum = Object.values(selection).reduce((a, b) => a + Number(b || 0), 0);
    if (sum !== count || Object.entries(selection).some(([resource, n]) => !CARD_TYPES.includes(resource) || !Number.isInteger(Number(n)) || Number(n) < 0 || Number(n) > (RESOURCES.includes(resource) ? player.resources[resource] : player.commodities[resource]))) throw new Error(`Discard exactly ${count} cards.`);
    for (const [resource, n] of Object.entries(selection)) {
      const returned = Number(n || 0);
      removeCards(player, resource, returned);
      if (RESOURCES.includes(resource)) state.bank[resource] = (state.bank[resource] ?? 0) + returned;
      else state.commodityBank[resource] = (state.commodityBank[resource] ?? 0) + returned;
    }
    state.pendingDiscards = state.pendingDiscards.filter((entry) => entry.playerId !== player.id);
    note(state, `${player.name} discarded ${count} cards.`, "system");
  }
  if (!state.pendingDiscards.length) {
    state.currentPlayer = state.robberOwner;
    if (isBarbarianAttack(state)) {
      const playerId = state.robberOwner;
      const victims = state.players.filter((entry) => entry.id !== playerId && Object.values(entry.resources).some((count) => count > 0)).map((entry) => entry.id);
      state.pendingRobberVictims = victims; state.robberMovement = "barbarian_seven"; state.returnPhase = "main"; state.returnDice = 7;
      if (victims.length) { state.phase = "steal"; note(state, "Discards are complete. Choose a player with resource cards to lose one at random.", "warning"); }
      else { state.phase = "main"; note(state, "Discards are complete; no opponent has a resource card to steal.", "system"); }
    }
    else if (isExplorersPirates(state) && epHasLairs(state) && legalExplorerPirateTiles(state).length) { state.phase = "ep_pirate_move"; note(state, "Discards are complete. Activate your pirate ship on a remote sea hex.", "warning"); }
    else if (isExplorersPirates(state)) { state.phase = "main"; note(state, "The discard step is complete; this Explorers & Pirates mission has no robber.", "system"); }
    else if (state.extensions.includes("cities_knights") && !state.barbarianAttacks) { state.phase = "main"; note(state, "The robber is inactive until the first barbarian attack.", "system"); }
    else state.phase = "move_robber";
  }
}

function finishRobberMove(state, playerId) {
  state.phase = state.returnPhase ?? "main";
  state.dice = Object.hasOwn(state, "returnDice") ? state.returnDice : 7;
  delete state.returnPhase; delete state.returnDice;
  delete state.robberMovement;
  state.pendingRobberVictims = [];
  state.currentPlayer = playerId;
}

export function reduceGame(state, action) {
  const next = structuredClone(state);
  next.pendingDefenseRewards ??= [];
  next.pendingProgressDiscards ??= [];
  next.pendingRollResolution ??= null;
  next.pendingKnightDisplacement ??= null;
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
      if (isExplorersPirates(next)) {
        next.setupIndex++;
        if (next.setupIndex >= next.setupOrder.length) finishSetup(next);
        else {
          next.currentPlayer = next.setupOrder[next.setupIndex];
          next.phase = next.setupIndex < next.players.length * 2 ? "setup_settlement" : (next.setupIndex - next.players.length * 2) % 2 === 0 ? "setup_road" : "setup_ship";
        }
      } else {
        next.lastSetupVertex = action.vertexId; next.phase = "setup_road";
      }
      break;
    }
    case "setup_road": {
      if (next.phase !== "setup_road" || next.currentPlayer !== playerId) throw new Error("Choose a road beside your settlement.");
      if (isExplorersPirates(next)) next.lastSetupVertex = next.setupVerticesByPlayer?.[playerId]?.settlementVertex;
      placeRoad(next, player, action.edgeId, true);
      if (isExplorersPirates(next)) {
        next.setupIndex++;
        next.currentPlayer = next.setupOrder[next.setupIndex];
        next.phase = "setup_ship";
        break;
      }
      next.setupIndex++;
      if (next.setupIndex >= next.setupOrder.length) finishSetup(next);
      else { next.currentPlayer = next.setupOrder[next.setupIndex]; next.phase = "setup_settlement"; }
      break;
    }
    case "setup_ship": {
      if (next.extensions.includes("seafarers") && next.phase === "setup_road" && next.currentPlayer === playerId) {
        const vertexId = next.lastSetupVertex;
        const edge = next.board.edges[action.edgeId];
        if (!edge || (edge.a !== vertexId && edge.b !== vertexId) || !legalShips(next, playerId).includes(action.edgeId)) throw new Error("Choose an open sea route beside your setup settlement.");
        if (player.pieces.ships >= 15) throw new Error("You have used all fifteen ship pieces.");
        player.ships.push({ edge: action.edgeId, builtTurn: -1 }); player.pieces.ships++;
        refreshClothLinks(next, player);
        note(next, `${player.name} placed a ship as a starting route.`, "build"); updateAwards(next);
        next.setupIndex++;
        if (next.setupIndex >= next.setupOrder.length) finishSetup(next);
        else { next.currentPlayer = next.setupOrder[next.setupIndex]; next.phase = "setup_settlement"; }
        break;
      }
      if (!isExplorersPirates(next) || next.phase !== "setup_ship" || next.currentPlayer !== playerId) throw new Error("Place your starting settler ship beside your harbor settlement.");
      const harborVertex = next.setupVerticesByPlayer?.[playerId]?.harborVertex;
      if (!legalExplorerStarterShipEdges(next, playerId).includes(action.edgeId)) throw new Error("Choose an open sea route beside your harbor settlement.");
      placeExplorerStarterShip(next, player, harborVertex, action.edgeId);
      next.setupIndex++;
      if (next.setupIndex >= next.setupOrder.length) finishSetup(next);
      else { next.currentPlayer = next.setupOrder[next.setupIndex]; next.phase = (next.setupIndex - next.players.length * 2) % 2 === 0 ? "setup_road" : "setup_ship"; }
      break;
    }
    case "build_knight": {
      requireTurn(next, playerId);
      if (!next.extensions.includes("cities_knights")) throw new Error("Knights are part of Cities & Knights.");
      if (!["main", "paired_action", "between_build"].includes(next.phase) || (next.phase === "main" && next.dice === null)) throw new Error("Roll before building a knight.");
      if (next.phase === "between_build" && next.betweenBuildUsed.includes(playerId)) throw new Error("You already built or passed in this between-turn phase.");
      player.knights ??= [];
      player.pieces.knights ??= 6;
      if (player.pieces.knights <= 0) throw new Error("You have no knight pieces left in your supply.");
      if (player.knights.filter((knight) => knight.strength === 1).length >= 2) throw new Error("You already have both basic knights on the board. Promote one to recruit another.");
      if (!legalKnightVertices(next, playerId).includes(action.vertexId)) throw new Error("Place a knight on a free intersection connected to your road network.");
      if (!canPay(player, "knight")) throw new Error("A basic knight costs one wool and one ore.");
      pay(next, player, COSTS.knight);
      player.knights.push({ vertex: action.vertexId, strength: 1, active: false, builtTurn: next.turn, activatedTurn: null });
      player.pieces.knights--;
      note(next, `${player.name} built an inactive basic knight.`, "build");
      updateAwards(next);
      if (next.phase === "between_build" && next.betweenBuildMode === "single") advanceBetweenBuild(next, playerId);
      checkVictory(next);
      break;
    }
    case "activate_knight": {
      requireTurn(next, playerId);
      if (!next.extensions.includes("cities_knights")) throw new Error("Knights are part of Cities & Knights.");
      if (!["main", "paired_action"].includes(next.phase) || (next.phase === "main" && next.dice === null)) throw new Error("Roll before activating a knight.");
      player.knights ??= [];
      const knight = player.knights.find((entry) => entry.vertex === action.vertexId && !entry.active);
      if (!knight) throw new Error("Choose one of your inactive knights.");
      if (!canPay(player, "activate_knight")) throw new Error("Activating a knight costs one grain.");
      pay(next, player, COSTS.activate_knight);
      knight.active = true; knight.activatedTurn = next.turn;
      note(next, `${player.name} activated a knight.`, "build");
      break;
    }
    case "move_knight": {
      requireTurn(next, playerId);
      if (!next.extensions.includes("cities_knights") || next.phase !== "main" || next.dice === null) throw new Error("Move knights during your action phase after rolling.");
      const move = legalKnightMoves(next, playerId, Number(action.fromVertex)).find((entry) => entry.toVertex === Number(action.toVertex));
      if (!move) throw new Error("An active knight can move along your unblocked road network to an empty intersection or displace a weaker opposing knight.");
      const knight = player.knights.find((entry) => entry.vertex === move.fromVertex);
      knight.vertex = move.toVertex; knight.active = false; knight.actedTurn = next.turn;
      const displacedOwner = move.displacedPlayerId === undefined ? null : playerById(next, move.displacedPlayerId);
      const displaced = displacedOwner?.knights.find((entry) => entry.vertex === move.toVertex) ?? null;
      if (move.displacedPlayerId !== undefined && (!displaced || displaced.strength >= knight.strength)) throw new Error("Only a stronger knight can displace an opponent's knight.");
      if (displaced && displacedOwner) {
        displacedOwner.knights.splice(displacedOwner.knights.indexOf(displaced), 1);
        if (legalKnightRelocations(next, displacedOwner.id, move.toVertex).length) {
          next.pendingKnightDisplacement = { playerId: displacedOwner.id, attackerId: playerId, fromVertex: move.toVertex, knight: structuredClone(displaced) };
          next.currentPlayer = displacedOwner.id; next.phase = "knight_displace";
          note(next, `${player.name} displaced ${displacedOwner.name}'s knight. ${displacedOwner.name} must move it along their own roads.`, "warning");
        } else {
          displacedOwner.pieces.knights++;
          note(next, `${player.name} displaced ${displacedOwner.name}'s knight; it had no legal destination and returned to supply.`, "warning");
        }
      } else note(next, `${player.name} moved a knight; it is now inactive.`, "build");
      updateAwards(next); checkVictory(next); break;
    }
    case "relocate_displaced_knight": {
      const pending = next.pendingKnightDisplacement;
      if (next.phase !== "knight_displace" || pending?.playerId !== playerId) throw new Error("You do not have a displaced knight to move.");
      const toVertex = Number(action.toVertex);
      if (!legalKnightRelocations(next, playerId, pending.fromVertex).includes(toVertex)) throw new Error("Move the displaced knight to an empty intersection connected to your road network.");
      const owner = playerById(next, playerId);
      owner.knights.push({ ...pending.knight, vertex: toVertex });
      next.pendingKnightDisplacement = null; next.phase = "main"; next.currentPlayer = pending.attackerId;
      note(next, `${owner.name} relocated their displaced knight; its status did not change.`, "build");
      updateAwards(next); checkVictory(next); break;
    }
    case "promote_knight": {
      requireTurn(next, playerId);
      if (!next.extensions.includes("cities_knights") || !["main", "paired_action"].includes(next.phase) || (next.phase === "main" && next.dice === null)) throw new Error("Promote knights during your action phase.");
      if (!action.free && player.knightPromotedTurn === next.turn) throw new Error("You may promote only one knight each turn.");
      const knight = player.knights.find((entry) => entry.vertex === Number(action.vertexId));
      if (!knight || knight.strength >= 3) throw new Error("Choose a basic or strong knight to promote.");
      if (knight.strength === 2 && player.progressTracks.politics < 3) throw new Error("Reach level 3 on Politics before promoting a strong knight.");
      if (player.knights.filter((entry) => entry.strength === knight.strength + 1).length >= 2) throw new Error("Both knights of that strength are already on the board.");
      if (!action.free && !canPay(player, "knight")) throw new Error("Promotion costs one wool and one ore.");
      if (!action.free) pay(next, player, COSTS.knight);
      knight.strength++; player.knightPromotedTurn = next.turn;
      note(next, `${player.name} promoted a knight to strength ${knight.strength}.`, "build");
      break;
    }
    case "improve_city": {
      requireTurn(next, playerId);
      const track = action.track;
      if (!next.extensions.includes("cities_knights") || !IMPROVEMENT_COMMODITY[track] || !["main", "paired_action"].includes(next.phase) || (next.phase === "main" && next.dice === null)) throw new Error("City improvements are available during your action phase.");
      if (!player.structures.some((building) => building.kind === "city")) throw new Error("You need a city on the board to buy an improvement.");
      const level = player.progressTracks[track] ?? 0;
      if (level >= 5) throw new Error("That city improvement track is complete.");
      const nextLevel = level + 1;
      const metropolis = next.expansions.cities_knights.metropolises[track];
      if (nextLevel >= 4 && metropolis?.playerId !== playerId && !player.structures.some((building) => building.kind === "city" && !building.metropolis)) throw new Error("Have an available city before reaching a metropolis level.");
      const commodity = IMPROVEMENT_COMMODITY[track];
      if (player.commodities[commodity] < nextLevel) throw new Error(`Level ${nextLevel} costs ${nextLevel} ${commodity}.`);
      player.commodities[commodity] -= nextLevel; next.commodityBank[commodity] += nextLevel;
      player.progressTracks[track] = nextLevel;
      assignMetropolis(next, player, track);
      note(next, `${player.name} improved ${track} to level ${nextLevel}.`, "build");
      checkVictory(next); break;
    }
    case "build_city_wall": {
      requireTurn(next, playerId);
      if (!next.extensions.includes("cities_knights") || !["main", "paired_action"].includes(next.phase) || (next.phase === "main" && next.dice === null)) throw new Error("Build city walls during your action phase.");
      if (player.pieces.cityWalls >= 3) throw new Error("You can build no more than three city walls.");
      const city = player.structures.find((building) => building.vertex === Number(action.vertexId) && building.kind === "city" && !building.cityWall);
      if (!city) throw new Error("Choose a city without a wall.");
      if (player.resources.brick < 2) throw new Error("A city wall costs two brick.");
      pay(next, player, { brick: 2 }); city.cityWall = true; player.pieces.cityWalls++;
      note(next, `${player.name} built a city wall.`, "build"); break;
    }
    case "play_progress": {
      requireTurn(next, playerId);
      if (!next.extensions.includes("cities_knights")) throw new Error("Progress cards are part of Cities & Knights.");
      if (next.usedDevelopment && next.phase === "main" && next.dice !== null) throw new Error("A base development card has already been played this turn.");
      playProgressCard(next, player, action);
      break;
    }
    case "roll": {
      requireTurn(next, playerId);
      if (next.phase !== "main" || next.dice !== null) throw new Error("You have already rolled this turn.");
      let total = next.forcedDiceTotal;
      if (total !== null && total !== undefined) next.forcedDiceTotal = null;
      else if (next.settings.balancedDice) { if (!next.diceDeck.length) next.diceDeck = createDiceDeck(); const index = randomIndex(next, next.diceDeck.length); total = next.diceDeck.splice(index, 1)[0]; }
      else total = 2 + randomIndex(next, 6) + randomIndex(next, 6);
      if (next.settings.noEarlySevens && next.round < 2 && total === 7) {
        if (next.settings.balancedDice) {
          next.diceDeck.push(total);
          const choices = next.diceDeck.map((value, index) => ({ value, index })).filter((entry) => entry.value !== 7);
          const chosen = choices[randomIndex(next, choices.length)]; total = next.diceDeck.splice(chosen.index, 1)[0];
        } else { do { total = 2 + randomIndex(next, 6) + randomIndex(next, 6); } while (total === 7); }
      }
      if (next.extensions.includes("cities_knights")) {
        const pairs = Array.from({ length: 6 }, (_, first) => Array.from({ length: 6 }, (_, second) => [first + 1, second + 1])).flat().filter(([first, second]) => first + second === total);
        const [redDie] = pairs[randomIndex(next, pairs.length)] ?? [1, 1];
        const eventDie = ["ship", "ship", "ship", "science", "trade", "politics"][randomIndex(next, 6)];
        resolveCitiesKnightsEvent(next, eventDie, redDie);
      }
      if (next.gameOver) break;
      if (next.pendingDefenseRewards.length || next.pendingProgressDiscards.length) {
        next.pendingRollResolution = { total, playerId };
        next.phase = next.pendingDefenseRewards.length ? "progress_choice" : "progress_discard";
      } else finishRolledDice(next, total, playerId);
      break;
    }
    case "choose_defense_progress": {
      const pendingPlayer = next.pendingDefenseRewards[0];
      if (next.phase !== "progress_choice" || pendingPlayer !== playerId) throw new Error("Wait for your progress-card choice.");
      const track = action.track;
      if (!["science", "trade", "politics"].includes(track) || !next.progressDecks[track]?.length) throw new Error("Choose a progress deck with cards remaining.");
      const name = next.progressDecks[track].pop();
      if (["printing", "constitution"].includes(name)) {
        player.scenarioVP++; note(next, `${player.name} gained a progress point from the defense reward.`, "build");
        if (player.id === next.currentPlayer) checkVictory(next);
      } else {
        player.progressCards.push({ name, track, turn: next.turn });
        if (player.id !== next.currentPlayer && player.progressCards.length > 4) next.pendingProgressDiscards.push(player.id);
        note(next, `${player.name} drew a ${track} progress card for the defense reward.`, "system");
      }
      next.pendingDefenseRewards.shift();
      if (!Object.values(next.progressDecks).some((deck) => deck.length)) next.pendingDefenseRewards = [];
      if (next.gameOver) { next.pendingDefenseRewards = []; next.pendingProgressDiscards = []; next.pendingRollResolution = null; }
      else if (next.pendingProgressDiscards.length) next.phase = "progress_discard";
      else if (next.pendingDefenseRewards.length) next.phase = "progress_choice";
      else resumePendingRoll(next);
      break;
    }
    case "discard": {
      if (next.phase !== "discard" || !next.pendingDiscards.some((entry) => entry.playerId === playerId)) throw new Error("You do not need to discard now.");
      discardCards(next, player, action.cards ?? {});
      break;
    }
    case "choose_gold": {
      const pending = next.pendingGoldChoices[0];
      if (next.phase !== "gold_choice" || !pending || pending.playerId !== playerId) throw new Error("Wait for your gold-field choice.");
      const picks = action.resources ?? [];
      const requested = Object.fromEntries(RESOURCES.map((resource) => [resource, picks.filter((entry) => entry === resource).length]));
      const availableCount = Math.min(pending.count, RESOURCES.reduce((sum, resource) => sum + Math.max(0, next.bank[resource] ?? 0), 0));
      if (picks.length !== availableCount || picks.some((resource) => !RESOURCES.includes(resource))) throw new Error(`Choose ${availableCount} resource card${availableCount === 1 ? "" : "s"}; that is all the bank can supply.`);
      if (Object.entries(requested).some(([resource, count]) => count > (next.bank[resource] ?? 0))) throw new Error("The bank does not have enough of one of those resources.");
      for (const [resource, count] of Object.entries(requested)) { player.resources[resource] += count; next.bank[resource] -= count; }
      next.pendingGoldChoices.shift();
      if (pending.kind === "gold" && pending.aqueductIfNoCard && picks.length === 0) next.pendingGoldChoices.push({ playerId, count: 1, kind: "aqueduct" });
      if (picks.length) note(next, `${player.name} chose ${picks.join(" and ")} from the gold fields.`, "trade");
      else note(next, `${player.name} could not take a resource because the bank was empty.`, "warning");
      if (!next.pendingGoldChoices.length) next.phase = "main";
      break;
    }
    case "move_robber": {
      if (next.phase !== "move_robber" || next.robberOwner !== playerId) throw new Error("Move the robber after the discards are complete.");
      const legalTiles = next.robberMovement === "knight_chase" ? legalRobberChaseTiles(next) : legalRobberTiles(next);
      if (!legalTiles.includes(Number(action.tileId))) throw new Error(next.settings.friendlyRobber ? "The friendly robber cannot block a player with 2 or fewer visible points." : "Choose a different hex for the robber.");
      if (Number(action.tileId) === next.board.robber && !(next.settings.friendlyRobber && legalTiles.length === 1)) throw new Error("Move the robber to a different hex.");
      next.board.robber = Number(action.tileId);
      let victims = [...new Set(next.board.tiles[Number(action.tileId)].vertices.map((vertexId) => structureAt(next, vertexId)?.playerId).filter((id) => id !== undefined && id !== playerId))];
      if (next.settings.friendlyRobber) victims = victims.filter((id) => visibleVictoryPoints(next, playerById(next, id)) > 2);
      victims = victims.filter((id) => cardTotal(playerById(next, id)) > 0);
      next.pendingRobberVictims = victims;
      if (victims.length) { next.phase = "steal"; note(next, `${player.name} moved the robber. Choose an adjacent player to rob.`, "warning"); }
      else { finishRobberMove(next, playerId); note(next, `${player.name} moved the robber.`, "system"); }
      break;
    }
    case "chase_robber": {
      requireTurn(next, playerId);
      if (!next.extensions.includes("cities_knights") || !["main", "paired_action"].includes(next.phase) || (next.phase === "main" && next.dice === null)) throw new Error("Chase the robber during your action phase after rolling.");
      const vertexId = Number(action.vertexId);
      if (!legalKnightRobberVertices(next, playerId).includes(vertexId)) throw new Error("Choose one of your active knights beside the robber.");
      const knight = player.knights.find((entry) => entry.vertex === vertexId);
      knight.active = false; knight.actedTurn = next.turn;
      next.robberOwner = playerId; next.robberMovement = "knight_chase"; next.returnPhase = next.phase; next.returnDice = next.dice;
      next.phase = "move_robber"; next.dice = 7;
      note(next, `${player.name} used an active knight to chase away the robber. Move it to a numbered hex.`, "warning");
      break;
    }
    case "chase_pirate": {
      requireTurn(next, playerId);
      if (!next.extensions.includes("cities_knights") || !next.extensions.includes("seafarers") || !["main", "paired_action"].includes(next.phase) || (next.phase === "main" && next.dice === null)) throw new Error("Chase the pirate during your action phase after rolling.");
      const vertexId = Number(action.vertexId);
      if (!legalKnightPirateVertices(next, playerId).includes(vertexId)) throw new Error("Choose one of your active knights beside the pirate.");
      const knight = player.knights.find((entry) => entry.vertex === vertexId);
      knight.active = false; knight.actedTurn = next.turn;
      next.robberOwner = playerId; next.robberMovement = "knight_pirate"; next.returnPhase = next.phase; next.returnDice = next.dice;
      next.phase = "move_robber"; next.dice = 7;
      note(next, `${player.name} used an active knight to chase away the pirate. Move it to a sea hex.`, "warning");
      break;
    }
    case "move_pirate": {
      if (!next.extensions.includes("seafarers") || next.phase !== "move_robber" || next.robberOwner !== playerId) throw new Error("Move the pirate after the discards are complete.");
      if (!(["roll", "knight_pirate"].includes(next.robberMovement))) throw new Error("This action can move the robber, not the pirate.");
      if (!legalPirateTiles(next).includes(Number(action.tileId))) throw new Error("Choose an open sea hex for the pirate.");
      next.board.pirate = Number(action.tileId);
      const tile = next.board.tiles[next.board.pirate];
      const edgeIds = new Set(tile.edges);
      const victims = next.players.filter((other) => other.id !== playerId && other.ships.some((ship) => edgeIds.has(ship.edge)) && cardTotal(other) > 0).map((other) => other.id);
      next.pendingRobberVictims = victims;
      if (victims.length) { next.phase = "steal_pirate"; note(next, `${player.name} moved the pirate. Choose a player with an adjacent ship to rob.`, "warning"); }
      else { finishRobberMove(next, playerId); note(next, `${player.name} moved the pirate.`, "system"); }
      break;
    }
    case "move_ep_pirate": {
      if (!isExplorersPirates(next) || !epHasLairs(next) || next.phase !== "ep_pirate_move" || next.currentPlayer !== playerId) throw new Error("Activate the pirate ship after discards on a 7.");
      const tileId = Number(action.tileId);
      if (!legalExplorerPirateTiles(next).includes(tileId)) throw new Error("Choose a remote sea hex for the pirate ship.");
      next.board.pirate = tileId;
      next.expansions.explorers_pirates.piratePlayerId = playerId;
      if (next.board.tiles[tileId].feature === "fish_shoal" && next.board.tiles[tileId].fishHaul) { next.board.tiles[tileId].fishHaul = false; next.expansions.explorers_pirates.fishHaulSupply++; }
      const edgeIds = new Set(next.board.tiles[tileId].edges);
      const victims = next.players.filter((entry) => entry.id !== playerId && entry.ships.some((ship) => edgeIds.has(ship.edge)) && (RESOURCES.some((resource) => entry.resources[resource] > 0) || (entry.coins ?? 0) > 0));
      if (victims.length) {
        const victim = victims[randomIndex(next, victims.length)];
        const resources = RESOURCES.flatMap((resource) => Array(victim.resources[resource]).fill(resource));
        if (resources.length) {
          const resource = resources[randomIndex(next, resources.length)];
          victim.resources[resource]--;
          player.resources[resource]++;
          note(next, `${player.name}'s pirate ship raided ${victim.name} and stole 1 ${resource}.`, "warning");
        } else if ((victim.coins ?? 0) > 0) {
          victim.coins--; player.coins++;
          note(next, `${player.name}'s pirate ship raided ${victim.name} and stole 1 gold.`, "warning");
        } else note(next, "The pirate ship found no resources or gold to steal.", "system");
      } else note(next, `${player.name} activated the pirate ship on a remote sea hex.`, "warning");
      next.phase = "main"; next.currentPlayer = playerId; next.dice = 7;
      break;
    }
    case "chase_ep_pirate": {
      requireTurn(next, playerId);
      if (next.phase !== "movement") throw new Error("Chase a pirate during your movement phase.");
      const edgeId = Number(action.edgeId);
      const ship = legalExplorerPirateBattleShips(next, playerId).find((entry) => entry.edge === edgeId);
      if (!ship) throw new Error("Choose a battle-ready ship beside an opponent's pirate ship.");
      ship.pirateAttemptTurn = next.turn;
      const roll = randomIndex(next, 6) + 1;
      const pirateBonusTiles = next.board.tiles.filter((tile) => tile.feature === "spice_farm" && tile.missionAbility === "pirate_bonus" && tile.spiceCrewOwners?.includes(playerId));
      const succeeds = roll === 6 || pirateBonusTiles.some((tile) => tile.number === roll) || (pirateBonusTiles.length >= 2 && roll >= 4);
      if (succeeds) {
        next.board.pirate = null;
        next.expansions.explorers_pirates.piratePlayerId = null;
        next.phase = "ep_pirate_place";
        next.pendingEPPirateOwner = playerId;
        note(next, `${player.name} rolled ${roll} and chased away the pirate ship. Place your pirate ship on a legal sea hex.`, "build");
      } else note(next, `${player.name} rolled ${roll}; the pirate ship held its position.`, "system");
      break;
    }
    case "place_ep_pirate": {
      requireTurn(next, playerId);
      if (!isExplorersPirates(next) || !epHasLairs(next) || next.phase !== "ep_pirate_place" || next.pendingEPPirateOwner !== playerId) throw new Error("Place your pirate ship after winning a chase.");
      const tileId = Number(action.tileId);
      if (!legalExplorerPirateTiles(next).includes(tileId)) throw new Error("Choose an allowed sea hex for your pirate ship.");
      next.board.pirate = tileId;
      next.expansions.explorers_pirates.piratePlayerId = playerId;
      if (next.board.tiles[tileId].feature === "fish_shoal" && next.board.tiles[tileId].fishHaul) { next.board.tiles[tileId].fishHaul = false; next.expansions.explorers_pirates.fishHaulSupply++; }
      next.pendingEPPirateOwner = null;
      next.phase = "movement";
      const edgeIds = new Set(next.board.tiles[tileId].edges);
      const victims = next.players.filter((entry) => entry.id !== playerId && entry.ships.some((entryShip) => edgeIds.has(entryShip.edge)) && (RESOURCES.some((resource) => entry.resources[resource] > 0) || (entry.coins ?? 0) > 0));
      if (victims.length) {
        const victim = victims[randomIndex(next, victims.length)];
        const resources = RESOURCES.flatMap((resource) => Array(victim.resources[resource]).fill(resource));
        if (resources.length) {
          const resource = resources[randomIndex(next, resources.length)];
          victim.resources[resource]--;
          player.resources[resource]++;
          note(next, `${player.name} placed a pirate ship beside ${victim.name}'s ship and stole 1 ${resource}.`, "warning");
        } else {
          victim.coins--;
          player.coins++;
          note(next, `${player.name} placed a pirate ship beside ${victim.name}'s ship and stole 1 gold.`, "warning");
        }
      } else note(next, `${player.name} placed a pirate ship on a sea hex.`, "build");
      break;
    }
    case "load_ep_crew": {
      requireTurn(next, playerId);
      if (!isExplorersPirates(next) || !epHasLairs(next) || next.phase !== "main" || next.dice === null) throw new Error("Load crew during your action phase after rolling.");
      if ((player.crewSupply ?? 0) <= 0) throw new Error("All your crew pieces are already in play.");
      const harbor = Number.isInteger(Number(action.vertexId)) ? player.structures.find((entry) => entry.vertex === Number(action.vertexId) && entry.kind === "harbor") : null;
      const ship = player.ships.find((entry) => {
        if (entry.edge !== Number(action.edgeId) || !canFitEpCargo(entry.cargo, "crew")) return false;
        const edge = next.board.edges[entry.edge];
        return edge && [edge.a, edge.b].some((vertexId) => player.structures.some((building) => building.kind === "harbor" && building.vertex === vertexId));
      });
      if (action.vertexId !== undefined ? !harbor || !canFitEpCargo(harbor.cargo, "crew") : !ship) throw new Error("Choose one of your harbor basins or an adjacent ship with room for crew.");
      if (!canPay(player, "crew")) throw new Error("A crew costs 1 wool and 1 ore.");
      if (harbor) harbor.cargo ??= emptyEpCargo();
      if (ship) ship.cargo ??= emptyEpCargo();
      pay(next, player, COSTS.crew);
      if (harbor) harbor.cargo.crews = (harbor.cargo.crews ?? 0) + 1;
      else ship.cargo.crews = (ship.cargo.crews ?? 0) + 1;
      player.crewSupply--;
      note(next, `${player.name} built a crew member ${harbor ? "in a harbor basin" : "aboard a ship"} for 1 wool and 1 ore.`, "build");
      break;
    }
    case "unload_ep_crew": {
      requireTurn(next, playerId);
      if (!isExplorersPirates(next) || !epHasLairs(next) || next.phase !== "movement") throw new Error("Unload crew during the movement phase.");
      const tileId = Number(action.tileId);
      const tile = next.board.tiles[tileId];
      const lair = next.expansions.explorers_pirates.pirateLairs?.[tileId];
      const ship = player.ships.find((entry) => entry.edge === Number(action.edgeId) && (entry.cargo?.crews ?? 0) > 0 && next.board.edges[entry.edge]?.tiles.includes(tileId));
      if (!ship || !next.expansions.explorers_pirates.revealedTiles.includes(tileId)) throw new Error("Choose a revealed lair or spice farm beside a ship carrying crew.");
      ship.cargo.crews--;
      if (tile.feature === "lair" && lair && !lair.captured && lair.crews.length < 3) {
        lair.crews.push({ playerId });
        note(next, `${player.name} sent a crew member to a pirate lair (${lair.crews.length}/3).`, "build");
        if (lair.crews.length === 3 && !next.expansions.explorers_pirates.pendingLairTiles.includes(tileId)) next.expansions.explorers_pirates.pendingLairTiles.push(tileId);
      } else if (epHasSpices(next) && tile.feature === "spice_farm" && !tile.spiceCrewOwners?.includes(playerId)) {
        tile.spiceCrewOwners ??= [];
        tile.spiceCrewOwners.push(playerId);
        note(next, `${player.name} befriended the village and unlocked its ${tile.missionAbility.replaceAll("_", " ")} ability.`, "build");
      } else throw new Error("That lair is already captured or full, or you have already sent a crew to this village.");
      break;
    }
    case "roll_ep_fish": {
      requireTurn(next, playerId);
      if (!isExplorersPirates(next) || !epHasFish(next) || next.phase !== "movement" || next.expansions.explorers_pirates.fishRollTurn === next.turn) throw new Error("Roll for fish once during your movement phase.");
      const expansion = next.expansions.explorers_pirates;
      expansion.fishRollTurn = next.turn;
      const roll = randomIndex(next, 6) + 1;
      const shoal = next.board.tiles.find((tile) => tile.feature === "fish_shoal" && expansion.revealedTiles.includes(tile.id) && tile.missionDie === roll && !tile.fishHaul && tile.id !== next.board.pirate);
      if (shoal && expansion.fishHaulSupply > 0) {
        shoal.fishHaul = true;
        expansion.fishHaulSupply--;
        note(next, `${player.name} rolled ${roll} and found a fish haul at shoal ${shoal.id + 1}.`, "build");
      } else note(next, `${player.name} rolled ${roll}; no matching fish shoal could take a haul.`, "system");
      break;
    }
    case "load_ep_fish": {
      requireTurn(next, playerId);
      if (!isExplorersPirates(next) || !epHasFish(next) || next.phase !== "movement") throw new Error("Load fish during the movement phase.");
      const tile = next.board.tiles[Number(action.tileId)];
      const ship = player.ships.find((entry) => entry.edge === Number(action.edgeId) && canFitEpCargo(entry.cargo, "fish") && next.board.edges[entry.edge]?.tiles.includes(tile?.id));
      if (!ship || !tile || tile.feature !== "fish_shoal" || !tile.fishHaul) throw new Error("Choose an empty ship beside a fish haul.");
      tile.fishHaul = false;
      ship.cargo ??= emptyEpCargo();
      ship.cargo.fish = 1;
      note(next, `${player.name} loaded a fish haul onto a ship.`, "build");
      break;
    }
    case "load_ep_spice": {
      requireTurn(next, playerId);
      if (!isExplorersPirates(next) || !epHasSpices(next) || next.phase !== "movement") throw new Error("Load spice sacks during the movement phase.");
      const tile = next.board.tiles[Number(action.tileId)];
      const ship = player.ships.find((entry) => entry.edge === Number(action.edgeId) && canFitEpCargo(entry.cargo, "spices") && next.board.edges[entry.edge]?.tiles.includes(tile?.id));
      if (!ship || !tile) throw new Error("Choose one of your ships beside a spice farm.");
      ship.cargo ??= emptyEpCargo();
      ship.cargo.spiceSources ??= [];
      if (tile.feature !== "spice_farm" || !tile.spiceCrewOwners?.includes(playerId) || (tile.spiceSacks ?? 0) <= 0 || tile.spiceSackOwners?.includes(playerId)) throw new Error("Choose an empty ship beside a spice farm where your crew has befriended the village and your sack remains.");
      tile.spiceSacks--;
      tile.spiceSackOwners ??= [];
      tile.spiceSackOwners.push(playerId);
      ship.cargo.spices++;
      ship.cargo.spiceSources.push(tile.id);
      note(next, `${player.name} loaded a spice sack onto a ship.`, "build");
      break;
    }
    case "deliver_ep_cargo": {
      requireTurn(next, playerId);
      if (!isExplorersPirates(next) || !epHasFish(next) || next.phase !== "movement") throw new Error("Deliver cargo during the movement phase.");
      const dockEdges = new Set(legalExplorerCouncilDockEdges(next));
      const ship = player.ships.find((entry) => entry.edge === Number(action.edgeId) && (entry.cargo?.fish || entry.cargo?.spices) && dockEdges.has(entry.edge));
      if (!ship) throw new Error("Choose a loaded ship whose end touches a Council dock.");
      const fish = ship.cargo.fish ?? 0;
      const spices = ship.cargo.spices ?? 0;
      for (let index = 0; index < fish; index++) advanceExplorerMission(next, player, "fish");
      for (let index = 0; index < spices; index++) advanceExplorerMission(next, player, "spices");
      next.expansions.explorers_pirates.fishHaulSupply += fish;
      next.expansions.explorers_pirates.spiceSackSupply += spices;
      ship.cargo.fish = 0;
      ship.cargo.spices = 0;
      ship.cargo.spiceSources = [];
      note(next, `${player.name} delivered ${fish ? `${fish} fish haul${fish === 1 ? "" : "s"}` : ""}${fish && spices ? " and " : ""}${spices ? `${spices} spice sack${spices === 1 ? "" : "s"}` : ""} to the Council and advanced the mission track.`, "build");
      recalculatePoints(next);
      checkVictory(next);
      break;
    }
    case "transfer_ep_cargo": {
      requireTurn(next, playerId);
      if (!isExplorersPirates(next) || next.phase !== "movement") throw new Error("Transfer cargo during the movement phase.");
      const kind = action.kind;
      const direction = action.direction;
      if (!["fish", "spices", "settler", "crew"].includes(kind) || !["store", "load", "swap"].includes(direction)) throw new Error("Choose a cargo piece to transfer.");
      const edgeId = Number(action.edgeId);
      const vertexId = Number(action.vertexId);
      const ship = player.ships.find((entry) => entry.edge === edgeId);
      const harbor = player.structures.find((entry) => entry.vertex === vertexId && entry.kind === "harbor");
      const edge = next.board.edges[edgeId];
      if (!ship || !harbor || !edge || ![edge.a, edge.b].includes(vertexId)) throw new Error("Cargo can move only between your ship and a harbor settlement at its end.");
      ship.cargo ??= emptyEpCargo();
      ship.cargo.spiceSources ??= [];
      harbor.cargo ??= emptyEpCargo();
      harbor.cargo.spiceSources ??= [];
      if (direction === "swap") {
        const supported = (cargo) => (!cargo.fish || epHasFish(next)) && (!cargo.spices || epHasSpices(next)) && (!cargo.crews || epHasLairs(next));
        if (!hasEpCargo(ship.cargo) || !hasEpCargo(harbor.cargo) || !supported(ship.cargo) || !supported(harbor.cargo)) throw new Error("A transshipment needs supported cargo in both the ship and harbor basin.");
        for (const field of ["settler", "crews", "fish", "spices", "spiceSources"]) [ship.cargo[field], harbor.cargo[field]] = [harbor.cargo[field], ship.cargo[field]];
        note(next, `${player.name} transshipped cargo between a ship and harbor settlement.`, "build");
        break;
      }
      if ((kind === "fish" && !epHasFish(next)) || (kind === "spices" && !epHasSpices(next)) || (kind === "crew" && !epHasLairs(next))) throw new Error("That cargo is not part of this mission.");
      const from = direction === "store" ? ship.cargo : harbor.cargo;
      const to = direction === "store" ? harbor.cargo : ship.cargo;
      const field = kind === "crew" ? "crews" : kind;
      const available = kind === "settler" ? from.settler : (from[field] ?? 0) > 0;
      if (!available || !canFitEpCargo(to, kind)) throw new Error("The source has no matching cargo or the destination has no capacity.");
      moveEpCargoPiece(from, to, kind);
      note(next, `${player.name} ${direction === "store" ? "stored cargo at" : "loaded cargo from"} a harbor settlement.`, "build");
      break;
    }
    case "boost_ep_ship": {
      requireTurn(next, playerId);
      if (!isExplorersPirates(next) || next.phase !== "movement" || epAbilityCount(next, playerId, "swift_voyage") < 1) throw new Error("Swift Voyage requires a friendly village and the movement phase.");
      const ship = player.ships.find((entry) => entry.edge === Number(action.edgeId));
      const used = Math.max(0, (ship?.routesVisitedThisTurn?.length ?? 1) - 1);
      if (!ship || (player.resources.sheep ?? 0) < 1 || ship.swiftVoyageBoostTurn === next.turn || (ship.movementLeft ?? 0) + used + 2 > 8) throw new Error("Choose a ship with room for a Swift Voyage boost and pay 1 wool.");
      pay(next, player, { sheep: 1 });
      ship.movementLeft = (ship.movementLeft ?? 0) + 2;
      ship.swiftVoyageBoostTurn = next.turn;
      note(next, `${player.name} spent 1 wool to give a ship 2 extra movement points.`, "build");
      break;
    }
    case "ep_fast_gold": {
      requireTurn(next, playerId);
      if (!isExplorersPirates(next) || !epHasSpices(next) || next.phase !== "main" || next.dice === null) throw new Error("Trade one resource for gold during your action phase.");
      const limit = epAbilityCount(next, playerId, "fast_gold") >= 2 ? 2 : 1;
      const used = player.fastGoldUsedTurn === next.turn ? (player.fastGoldUsedCount ?? 0) : 0;
      if (used >= limit || !RESOURCES.includes(action.resource) || player.resources[action.resource] <= 0 || next.coinBank <= 0) throw new Error("You do not have an available Fast Gold trade or the chosen resource.");
      player.resources[action.resource]--;
      next.bank[action.resource]++;
      gainExplorerGold(next, player, 1);
      player.fastGoldUsedTurn = next.turn;
      player.fastGoldUsedCount = used + 1;
      note(next, `${player.name} sold 1 ${action.resource} for 1 gold using Fast Gold.`, "trade");
      break;
    }
    case "steal_resource": {
      if (!(["steal", "steal_pirate"].includes(next.phase)) || next.robberOwner !== playerId) throw new Error("Choose a player after moving the robber or pirate.");
      const victimId = Number(action.victimId);
      if (!next.pendingRobberVictims.includes(victimId)) throw new Error("That player cannot be robbed from this hex.");
      const target = playerById(next, victimId);
      const stealable = next.robberMovement === "barbarian_seven" ? RESOURCES : CARD_TYPES;
      const cards = stealable.flatMap((type) => Array(getCardCount(target, type)).fill(type));
      if (!cards.length) throw new Error("That player has no resource cards to steal.");
      const stolen = cards[randomIndex(next, cards.length)];
      removeCards(target, stolen, 1); addCards(player, stolen, 1);
      note(next, `${player.name} stole a card from ${target.name}.`, "warning");
      finishRobberMove(next, playerId);
      break;
    }
    case "build_settlement": {
      requireTurn(next, playerId); if (!["main", "paired_action", "between_build"].includes(next.phase)) throw new Error("Finish the current table step before building.");
      if (next.phase === "main" && next.dice === null) throw new Error("Roll before building.");
      if (next.phase === "between_build" && next.betweenBuildUsed.includes(playerId)) throw new Error("You already built or passed in this between-turn phase.");
      if (!canPay(player, "settlement")) throw new Error("A settlement costs one lumber, brick, wool, and grain.");
      placeSettlement(next, player, action.vertexId, false);
      if (next.phase === "between_build" && next.betweenBuildMode === "single") {
        advanceBetweenBuild(next, playerId);
        if (player.caravanDue) { player.caravanDue = false; startCaravanVote(next, playerId, { phase: next.phase, currentPlayer: next.currentPlayer }); }
      }
      checkVictory(next); break;
    }
    case "build_city": {
      if (isExplorersPirates(next)) throw new Error("Explorers & Pirates does not use cities; upgrade a coastal settlement to a harbor settlement instead.");
      requireTurn(next, playerId); if (!["main", "paired_action", "between_build"].includes(next.phase)) throw new Error("Finish the current table step before building.");
      if (next.phase === "main" && next.dice === null) throw new Error("Roll before building.");
      if (next.phase === "between_build" && next.betweenBuildUsed.includes(playerId)) throw new Error("You already built or passed in this between-turn phase.");
      const existing = player.structures.find((building) => building.vertex === action.vertexId && building.kind === "settlement");
      if (!existing) throw new Error("A city upgrades one of your settlements.");
      if (player.pieces.cities >= 4) throw new Error("You have used all four city pieces.");
      if (!canPay(player, "city")) throw new Error("A city costs two grain and three ore.");
      pay(next, player, COSTS.city); existing.kind = "city"; player.pieces.cities++; player.pieces.settlements--; if (isCaravans(next)) player.caravanDue = true; if (isMerchantTrains(next) && ["main", "paired_action"].includes(next.phase)) player.builtThisActionPhase = true; note(next, `${player.name} upgraded a settlement to a city.`, "build");
      if (isBarbarianAttack(next)) runCoastalBarbarianAttack(next);
      if (next.phase === "between_build" && next.betweenBuildMode === "single") {
        advanceBetweenBuild(next, playerId);
        if (player.caravanDue) { player.caravanDue = false; startCaravanVote(next, playerId, { phase: next.phase, currentPlayer: next.currentPlayer }); }
      }
      checkVictory(next); break;
    }
    case "build_harbor": {
      requireTurn(next, playerId);
      if (!isExplorersPirates(next) || next.phase !== "main" || next.dice === null) throw new Error("Upgrade a coastal settlement to a harbor during your build phase after rolling.");
      const building = player.structures.find((entry) => entry.vertex === Number(action.vertexId) && entry.kind === "settlement");
      const coastal = building && next.board.vertices[building.vertex].edges.some((edgeId) => edgeHasSea(next, edgeId));
      if (!coastal) throw new Error("A harbor settlement upgrades one of your coastal settlements.");
      if (player.pieces.harbors >= 4) throw new Error("You have used all four harbor settlements.");
      if (!canPay(player, "harbor")) throw new Error("A harbor settlement costs two grain and two ore.");
      pay(next, player, COSTS.harbor); building.kind = "harbor"; building.cargo = emptyEpCargo(); player.pieces.harbors++; player.pieces.settlements--;
      note(next, `${player.name} upgraded a coastal settlement to a harbor settlement.`, "build");
      updateAwards(next); checkVictory(next); break;
    }
    case "build_settler": {
      requireTurn(next, playerId);
      if (!isExplorersPirates(next) || next.phase !== "main" || next.dice === null) throw new Error("Build a settler during your build phase after rolling.");
      if (player.pieces.settlers <= 0) throw new Error("You have no settler pieces in your supply.");
      const toHarbor = action.vertexId !== undefined && action.vertexId !== null;
      const harbor = toHarbor ? player.structures.find((entry) => entry.vertex === Number(action.vertexId) && entry.kind === "harbor") : null;
      const ship = toHarbor ? null : player.ships.find((entry) => entry.edge === Number(action.edgeId) && canFitEpCargo(entry.cargo, "settler") && [next.board.edges[entry.edge]?.a, next.board.edges[entry.edge]?.b].some((vertexId) => player.structures.some((building) => building.kind === "harbor" && building.vertex === vertexId)));
      if (toHarbor ? !harbor || !canFitEpCargo(harbor.cargo, "settler") : !ship) throw new Error("Choose an empty harbor basin or a ship with room beside one of your harbor settlements.");
      if (!canPay(player, "settlement")) throw new Error("A settler costs one lumber, brick, wool, and grain.");
      if (harbor) harbor.cargo ??= emptyEpCargo();
      if (ship) ship.cargo ??= emptyEpCargo();
      pay(next, player, COSTS.settlement);
      if (harbor) harbor.cargo.settler = true; else ship.cargo.settler = true;
      player.pieces.settlers--;
      note(next, `${player.name} built a settler ${harbor ? "in a harbor basin" : "aboard a ship"}.`, "build");
      break;
    }
    case "start_wonder": {
      requireTurn(next, playerId);
      if (!isWondersOfCatan(next)) throw new Error("Wonder building is available only in The Wonders of Catan.");
      if (!["main", "paired_action", "between_build"].includes(next.phase) || (next.phase === "main" && next.dice === null)) throw new Error("Roll before starting a wonder.");
      const wonder = getWonderChoices(next, playerId).find((entry) => entry.id === action.wonderId);
      if (!wonder?.eligible) throw new Error("Meet an unclaimed wonder's requirement before choosing it. You may build only one wonder.");
      if (!wonder.canStart) throw new Error("You need the printed five-resource cost to start this wonder.");
      pay(next, player, wonder.cost);
      next.expansions.seafarers.wonders.claimed[wonder.id] = playerId;
      player.wonder = { id: wonder.id, level: 1 };
      note(next, `${player.name} started the ${wonder.name} and completed level 1.`, "build");
      checkVictory(next);
      if (!next.gameOver && next.phase === "between_build" && next.betweenBuildMode === "single") advanceBetweenBuild(next, playerId);
      break;
    }
    case "build_wonder_level": {
      requireTurn(next, playerId);
      if (!isWondersOfCatan(next) || !player.wonder) throw new Error("Choose a wonder before building its levels.");
      if (!["main", "paired_action", "between_build"].includes(next.phase) || (next.phase === "main" && next.dice === null)) throw new Error("Roll before building a wonder level.");
      const wonder = WONDER_DEFINITIONS.find((entry) => entry.id === player.wonder.id);
      if (!wonder || player.wonder.level >= 4) throw new Error("Your wonder is already complete.");
      if (!hasResources(player, wonder.cost)) throw new Error("You need the printed five-resource cost for the next level.");
      pay(next, player, wonder.cost);
      player.wonder.level++;
      note(next, `${player.name} advanced the ${wonder.name} to level ${player.wonder.level}.`, "build");
      checkVictory(next);
      if (!next.gameOver && next.phase === "between_build" && next.betweenBuildMode === "single") advanceBetweenBuild(next, playerId);
      break;
    }
    case "build_road": {
      requireTurn(next, playerId); if (!["main", "paired_action", "between_build"].includes(next.phase)) throw new Error("Finish the current table step before building.");
      if (next.phase === "main" && next.dice === null && next.freeRoads <= 0) throw new Error("Roll before building.");
      if (next.phase === "between_build" && next.betweenBuildUsed.includes(playerId)) throw new Error("You already built or passed in this between-turn phase.");
      placeRoad(next, player, action.edgeId, false); if (next.phase === "between_build" && next.betweenBuildMode === "single") advanceBetweenBuild(next, playerId); checkVictory(next); break;
    }
    case "build_bridge": {
      requireTurn(next, playerId); if (!isRivers(next) || !["main", "paired_action", "between_build"].includes(next.phase)) throw new Error("Bridges are available during your action phase in Rivers of Catan.");
      if (next.phase === "main" && next.dice === null) throw new Error("Roll before building.");
      if (next.phase === "between_build" && next.betweenBuildUsed.includes(playerId)) throw new Error("You already built or passed in this between-turn phase.");
      placeBridge(next, player, Number(action.edgeId)); if (next.phase === "between_build" && next.betweenBuildMode === "single") advanceBetweenBuild(next, playerId); checkVictory(next); break;
    }
    case "build_ship": {
      requireTurn(next, playerId); if (!["main", "paired_action", "between_build"].includes(next.phase)) throw new Error("Finish the current table step before building.");
      if (next.phase === "main" && next.dice === null && next.freeRoads <= 0) throw new Error("Roll before building.");
      if (next.phase === "between_build" && next.betweenBuildUsed.includes(playerId)) throw new Error("You already built or passed in this between-turn phase.");
      placeShip(next, player, Number(action.edgeId), action.replaceEdgeId == null ? null : Number(action.replaceEdgeId)); if (next.phase === "between_build" && next.betweenBuildMode === "single") advanceBetweenBuild(next, playerId); checkVictory(next); break;
    }
    case "move_ship": {
      requireTurn(next, playerId);
      if (isExplorersPirates(next)) {
        if (next.phase !== "movement") throw new Error("Move ships during the movement phase after building and trading.");
        const move = legalShipMoves(next, playerId).find((entry) => entry.fromEdge === Number(action.fromEdge) && entry.toEdge === Number(action.toEdge));
        if (!move) throw new Error("Choose an adjacent open sea route; this ship may move up to four routes this turn.");
        const ship = player.ships.find((entry) => entry.edge === move.fromEdge && (entry.movementLeft ?? 0) > 0 && (player.movingShipEdge == null || player.movingShipEdge === entry.edge));
        if (!ship) throw new Error("Choose a ship that still has movement left this turn.");
        const hostilePirate = next.board.pirate != null && next.expansions.explorers_pirates?.piratePlayerId !== playerId;
        const usesPirateRoutes = hostilePirate && [next.board.edges[move.fromEdge], next.board.edges[move.toEdge]].some((route) => route.tiles.includes(next.board.pirate));
        if (usesPirateRoutes && ship.pirateTributePaidTurn !== next.turn) {
          if ((player.coins ?? 0) < 1) throw new Error("Pay 1 gold tribute before moving through an opponent's pirate hex.");
          player.coins--;
          next.coinBank++;
          ship.pirateTributePaidTurn = next.turn;
          note(next, `${player.name} paid 1 gold tribute to pass the pirate ship.`, "trade");
        }
        ship.routesVisitedThisTurn ??= [move.fromEdge];
        if (!ship.routesVisitedThisTurn.includes(move.toEdge)) ship.routesVisitedThisTurn.push(move.toEdge);
        ship.edge = move.toEdge; ship.movementLeft--; player.movingShipEdge = move.toEdge;
        const revealed = new Set(next.expansions.explorers_pirates.revealedTiles);
        const newlyRevealed = (next.board.edges[move.toEdge].tiles ?? []).filter((tileId) => {
          const tile = next.board.tiles[tileId];
          return tile.islandId && !tile.homeIsland && !revealed.has(tileId);
        });
        for (const tileId of newlyRevealed) {
          revealed.add(tileId);
          const tile = next.board.tiles[tileId];
          const resource = RESOURCE_FOR_TERRAIN[tile.terrain];
          if (tile.feature === "lair" || tile.feature === "spice_farm") {
            const gold = gainExplorerGold(next, player, 2);
            note(next, `${player.name} discovered a ${tile.feature === "lair" ? "pirate lair" : "spice village"} and gained ${gold} gold.`, "build");
          }
          else if (resource && next.bank[resource] > 0) { player.resources[resource]++; next.bank[resource]--; note(next, `${player.name} discovered ${tile.terrain} and gained 1 ${resource}.`, "build"); }
          else if (tile.terrain === "sea") { const gold = Math.min(2, next.coinBank ?? 0); player.coins += gold; next.coinBank -= gold; note(next, `${player.name} discovered open water and gained ${gold} gold.`, "build"); }
          else note(next, `${player.name} discovered a new ${tile.terrain} hex.`, "build");
        }
        next.expansions.explorers_pirates.revealedTiles = [...revealed];
        if (newlyRevealed.length) { ship.movementLeft = 0; player.movingShipEdge = null; }
        else if (ship.movementLeft <= 0) player.movingShipEdge = null;
        checkVictory(next); break;
      }
      if (!["main", "paired_action"].includes(next.phase) || (next.phase === "main" && next.dice === null)) throw new Error("Roll before moving a ship.");
      const move = legalShipMoves(next, playerId).find((entry) => entry.fromEdge === Number(action.fromEdge) && entry.toEdge === Number(action.toEdge));
      if (!move) throw new Error("Only one open ship that was built on an earlier turn may move this turn.");
      const ship = player.ships.find((entry) => entry.edge === move.fromEdge);
      ship.edge = move.toEdge; ship.movedTurn = next.turn; player.shipMoveTurn = next.turn;
      resolveForgottenTribeReward(next, player, move.toEdge);
      refreshClothLinks(next, player);
      note(next, `${player.name} moved a ship.`, "build"); updateAwards(next); checkVictory(next); break;
    }
    case "found_settlement": {
      requireTurn(next, playerId);
      if (!isExplorersPirates(next) || next.phase !== "movement") throw new Error("Build a remote settlement from a settler ship during the movement phase.");
      const vertexId = Number(action.vertexId);
      if (!legalExplorerSettleVertices(next, playerId).includes(vertexId)) throw new Error("Choose a free revealed island corner beside one of your settler ships.");
      const ship = player.ships.find((entry) => entry.cargo?.settler && [next.board.edges[entry.edge].a, next.board.edges[entry.edge].b].includes(vertexId));
      player.structures.push({ vertex: vertexId, kind: "settlement" });
      player.pieces.settlements++;
      player.ships.splice(player.ships.indexOf(ship), 1);
      player.pieces.ships = player.ships.length;
      player.pieces.settlers++;
      note(next, `${player.name} founded a settlement from a settler ship. The ship returned to supply.`, "build");
      updateAwards(next); checkVictory(next); break;
    }
    case "pass_between_build": {
      requireTurn(next, playerId); if (next.phase !== "between_build") throw new Error("There is no between-turn build phase right now.");
      if (next.betweenBuildUsed.includes(playerId)) throw new Error("You already passed in this between-turn phase.");
      note(next, `${player.name} passed on the between-turn build.`); advanceBetweenBuild(next, playerId); break;
    }
    case "discard_progress": {
      const duringRoll = next.phase === "progress_discard" && next.pendingRollResolution && next.pendingProgressDiscards[0] === playerId;
      if (!duringRoll && (next.phase !== "progress_discard" || next.currentPlayer !== playerId)) throw new Error("Choose a progress card to discard before ending your turn.");
      const card = player.progressCards.find((entry) => entry.name === action.cardName);
      if (!card) throw new Error("Choose one of the progress cards in your hand.");
      player.progressCards.splice(player.progressCards.indexOf(card), 1);
      next.progressDecks[card.track]?.unshift(card.name);
      if (duringRoll) {
        next.pendingProgressDiscards.shift();
        if (next.pendingProgressDiscards.length) next.phase = "progress_discard";
        else if (next.pendingDefenseRewards.length) next.phase = "progress_choice";
        else resumePendingRoll(next);
      } else if (player.progressCards.length <= 4) {
        const camelDue = Boolean(player.caravanDue); player.caravanDue = false;
        endTurn(next);
        if (camelDue && !next.gameOver) startCaravanVote(next, playerId, { phase: next.phase, currentPlayer: next.currentPlayer });
      }
      break;
    }
    case "bank_trade": {
      requireTurn(next, playerId); if (!["main", "paired_action"].includes(next.phase) || (next.phase === "main" && next.dice === null)) throw new Error("Roll and finish the robber step before trading.");
      const buyingGold = isRivers(next) && action.get === "coins";
      const sellingForGold = (isExplorersPirates(next) || isBarbarianAttack(next)) && action.get === "coins";
      const spendingGold = (isExplorersPirates(next) || isBarbarianAttack(next)) && action.give === "coins";
      const canSellForGold = RESOURCES.includes(action.give) || (next.extensions.includes("cities_knights") && COMMODITIES.includes(action.give));
      if ((!CARD_TYPES.includes(action.give) && !spendingGold) || (!CARD_TYPES.includes(action.get) && !buyingGold && !sellingForGold) || ((buyingGold || sellingForGold) && !canSellForGold)) throw new Error("Choose cards in your hand and from the supply.");
      const trackRatio = next.extensions.includes("cities_knights") && COMMODITIES.includes(action.give) && player.progressTracks.trade >= 3 ? 2 : 4;
      const merchantFleetRatio = next.expansions.cities_knights?.merchantFleet?.playerId === playerId && next.expansions.cities_knights.merchantFleet.type === action.give ? 2 : 4;
      const hasGeneralPort = next.board.ports.some((port) => {
        const edge = next.board.edges[port.edge];
        return !port.resource && [edge.a, edge.b].some((vertexId) => player.structures.some((building) => building.vertex === vertexId && !isBuildingConquered(next, building)));
      });
      const portTradeRatio = spendingGold ? 2 : sellingForGold ? (isBarbarianAttack(next) ? portRatio(next, player, action.give) : hasGeneralPort ? 3 : 4) : isExplorersPirates(next) && RESOURCES.includes(action.give) ? 3 : RESOURCES.includes(action.give) ? portRatio(next, player, action.give) : hasGeneralPort ? 3 : 4;
      const merchantRatio = state.expansions.cities_knights?.merchant?.playerId === playerId && state.expansions.cities_knights.merchant.resource === action.give ? 2 : 4;
      const ratio = Math.min(Number(next.settings.tradeRatio), portTradeRatio, trackRatio, merchantFleetRatio, merchantRatio);
      const amount = Number(action.amount ?? ratio);
      if (!Number.isInteger(amount) || amount < ratio || (!spendingGold && action.give === action.get)) throw new Error("Choose a valid bank trade and the correct port ratio.");
      if (spendingGold) {
        if (amount !== 2 || player.coins < 2 || player.coinsUsedThisTurn >= 2) throw new Error("Spend exactly 2 gold for a resource, up to twice during your build and trade phase.");
        if (!RESOURCES.includes(action.get) || next.bank[action.get] < 1) throw new Error("Choose an available basic resource from the supply.");
        player.coins -= 2; player.coinsUsedThisTurn++; next.coinBank = (next.coinBank ?? 0) + 2;
        player.resources[action.get]++; next.bank[action.get]--;
        note(next, `${player.name} spent 2 gold for 1 ${action.get}.`, "trade"); checkVictory(next); break;
      }
      if (getCardCount(player, action.give) < amount) throw new Error(`You need ${amount} ${action.give}.`);
      if (buyingGold) {
        if ((next.coinBank ?? 0) < 1) throw new Error("The coin supply is empty.");
        removeCards(player, action.give, amount); changeBankCount(next, action.give, amount); addRiverCoins(next, player, 1);
        note(next, `${player.name} traded ${amount} ${action.give} for 1 gold coin.`, "trade"); checkVictory(next); break;
      }
      if (sellingForGold) {
        if ((next.coinBank ?? 0) < 1) throw new Error("The gold supply is empty.");
        removeCards(player, action.give, amount); changeBankCount(next, action.give, amount); player.coins++; next.coinBank--;
        note(next, `${player.name} traded ${amount} ${action.give} for 1 gold.`, "trade"); break;
      }
      if (getBankCount(next, action.get) < 1) throw new Error(`The supply has no ${action.get} cards to trade.`);
      removeCards(player, action.give, amount); addCards(player, action.get, 1); changeBankCount(next, action.give, amount); changeBankCount(next, action.get, -1); note(next, `${player.name} traded ${amount} ${action.give} for 1 ${action.get} with the supply.`, "trade"); break;
    }
    case "trade_gold": {
      requireTurn(next, playerId);
      if ((!isRivers(next) && !isExplorersPirates(next) && !isBarbarianAttack(next)) || !["main", "paired_action"].includes(next.phase)) throw new Error("Gold trades are available during a supported gold scenario's action phase.");
      if (player.coins < 2 || player.coinsUsedThisTurn >= 2) throw new Error("Spend two gold for one resource, up to twice per turn.");
      if (!RESOURCES.includes(action.resource) || next.bank[action.resource] < 1) throw new Error("Choose an available basic resource from the supply.");
      player.coins -= 2; player.coinsUsedThisTurn++; next.coinBank += 2;
      player.resources[action.resource]++; next.bank[action.resource]--;
      updateRiverWealth(next); note(next, `${player.name} spent 2 gold for 1 ${action.resource}.`, "trade"); checkVictory(next); break;
    }
    case "buy_development": {
      requireTurn(next, playerId); if (!["main", "paired_action"].includes(next.phase) || (next.phase === "main" && next.dice === null)) throw new Error("Roll and finish the robber step before buying a card.");
      if (next.extensions.includes("cities_knights")) throw new Error("Cities & Knights uses progress cards, not base development cards.");
      if (isBarbarianAttack(next)) {
        reshuffleBarbarianCards(next);
        if (!next.devDeck.length) throw new Error("The Barbarian Attack development-card pile is empty.");
        if (!canPay(player, "development")) throw new Error("A development card costs one wool, grain, and ore.");
        pay(next, player, COSTS.development);
        let type = next.devDeck.pop();
        let replacements = 0;
        while (type === "capture" && !next.board.coastalOrder.some((tileId) => next.board.tiles[tileId].barbarianCount > 0) && replacements++ < 26) {
          next.expansions.traders_barbarians.cardDiscard.push(type);
          reshuffleBarbarianCards(next);
          if (!next.devDeck.length) throw new Error("The Barbarian Attack development-card pile is empty.");
          type = next.devDeck.pop();
        }
        next.pendingBarbarianCard = { playerId, type };
        next.phase = "barbarian_card";
        note(next, `${player.name} bought a Barbarian Attack card: ${type.replaceAll("_", " ")}. Play it now.`, "build");
        break;
      }
      if (!next.devDeck.length) throw new Error("The development deck is empty.");
      if (!canPay(player, "development")) throw new Error("A development card costs one wool, grain, and ore.");
      pay(next, player, COSTS.development); const type = next.devDeck.pop(); player.development.push({ type, boughtTurn: next.turn }); note(next, `${player.name} bought a development card.`, "build"); checkVictory(next); break;
    }
    case "play_development": {
      requireTurn(next, playerId); if (!["main", "paired_action"].includes(next.phase)) throw new Error("Finish the current table step before playing a card.");
      if (next.extensions.includes("cities_knights")) throw new Error("Cities & Knights uses progress cards, not base development cards.");
      if (next.usedDevelopment) throw new Error("You can play only one development card per turn.");
      const card = player.development.find((item) => item.type === action.card && item.boughtTurn < next.turn);
      if (!card || card.type === "victory_point") throw new Error("That development card is not available to play.");
      if (card.type === "knight") { player.development.splice(player.development.indexOf(card), 1); player.playedKnights++; next.returnPhase = next.phase; next.returnDice = next.dice; next.phase = "move_robber"; next.robberOwner = playerId; next.robberMovement = "knight"; next.dice = 7; next.usedDevelopment = true; note(next, `${player.name} played a Knight. Move the robber.`, "build"); updateAwards(next); }
      if (card.type === "monopoly") { const resource = action.resource; if (!RESOURCES.includes(resource)) throw new Error("Choose a resource for Monopoly."); let count = 0; for (const other of next.players) if (other.id !== playerId) { count += other.resources[resource]; other.resources[resource] = 0; } player.resources[resource] += count; player.development.splice(player.development.indexOf(card), 1); next.usedDevelopment = true; note(next, `${player.name} played Monopoly and collected ${count} ${resource}.`, "build"); }
      if (card.type === "year_of_plenty") { const picks = action.resources ?? []; if (picks.length !== 2 || picks.some((resource) => !RESOURCES.includes(resource))) throw new Error("Choose two resources."); if (picks.some((resource) => next.bank[resource] < 1)) throw new Error("The bank does not have those cards available."); for (const resource of picks) { player.resources[resource]++; next.bank[resource]--; } player.development.splice(player.development.indexOf(card), 1); next.usedDevelopment = true; note(next, `${player.name} played Year of Plenty.`, "build"); }
      if (card.type === "road_building") { player.development.splice(player.development.indexOf(card), 1); next.freeRoads = 2; next.usedDevelopment = true; note(next, `${player.name} played Road Building. Place up to two free roads.`, "build"); }
      break;
    }
    case "resolve_barbarian_card": {
      requireTurn(next, playerId);
      playBarbarianCard(next, player, action);
      break;
    }
    case "move_barbarian_knight": {
      requireTurn(next, playerId);
      if (!isBarbarianAttack(next) || next.phase !== "barbarian_movement") throw new Error("Move knights only in the end-of-turn phase of Barbarian Attack.");
      const fromEdge = Number(action.fromEdge); const toEdge = Number(action.toEdge);
      const legal = legalBarbarianKnightMoves(next, playerId, fromEdge, action.fast ? 5 : 3).find((move) => move.toEdge === toEdge);
      if (!legal) throw new Error("Move this knight no more than three connected edges, or spend one grain to move up to five.");
      if (action.fast && !canPay(player, { wheat: 1 })) throw new Error("A five-edge knight move costs one grain.");
      const knight = player.barbarianKnights.find((entry) => entry.edge === fromEdge);
      if (action.fast) pay(next, player, { wheat: 1 });
      knight.edge = toEdge; knight.movedTurn = next.turn;
      note(next, `${player.name} moved a knight ${legal.steps} edge${legal.steps === 1 ? "" : "s"}.`, "build");
      break;
    }
    case "finish_barbarian_movement": {
      requireTurn(next, playerId);
      if (!isBarbarianAttack(next) || next.phase !== "barbarian_movement") throw new Error("Finish the knight-movement phase first.");
      const castleEdges = new Set(next.board.tiles[next.board.castleHexId]?.edges ?? []);
      if (player.barbarianKnights.some((knight) => castleEdges.has(knight.edge) && knight.movedTurn !== next.turn)) throw new Error("Every knight on the castle must move this turn.");
      resolveBarbarianBattles(next);
      recalculatePoints(next);
      checkVictory(next);
      if (!next.gameOver) endTurn(next);
      break;
    }
    case "fish_action": {
      requireTurn(next, playerId);
      if (!isFishermen(next) || !["main", "paired_action"].includes(next.phase)) throw new Error("Fish tokens are available in the Fishermen of Catan scenario during your action phase.");
      const actionName = action.fishAction;
      const costs = { remove_robber: 2, remove_pirate: 2, steal: 3, resource: 4, road: 5, ship: 5, development: 7 };
      const cost = costs[actionName];
      if (!cost || (actionName === "remove_pirate" && !next.extensions.includes("seafarers")) || (actionName === "ship" && !next.extensions.includes("seafarers")) || (actionName === "development" && !next.extensions.includes("cities_knights") && !next.devDeck.length)) throw new Error("That fish-token action is unavailable.");
      const indexes = action.fishTokenIndexes ?? [];
      if (!indexes.length || indexes.some((index) => !Number.isInteger(Number(index)) || Number(index) < 0 || Number(index) >= player.fishTokens.length) || new Set(indexes.map(Number)).size !== indexes.length) throw new Error("Select the fish tokens you want to spend.");
      const spent = indexes.map((index) => player.fishTokens[Number(index)]);
      if (spent.some((value) => ![1, 2, 3].includes(value)) || spent.reduce((sum, value) => sum + value, 0) < cost) throw new Error(`Select fish tokens worth at least ${cost}.`);
      if ((actionName === "remove_robber" && next.board.robber === null) || (actionName === "remove_pirate" && next.board.pirate === null)) throw new Error("There is no robber or pirate on the board to remove.");
      if (actionName === "steal" && !next.players.some((entry) => entry.id !== playerId && cardTotal(entry) > 0)) throw new Error("There are no cards to steal.");
      if (actionName === "resource" && (!RESOURCES.includes(action.resource) || next.bank[action.resource] < 1)) throw new Error("Choose a basic resource that is available in the bank.");
      if (actionName === "road" && player.pieces.roads >= 15) throw new Error("You have used all fifteen road pieces.");
      if (actionName === "ship" && player.pieces.ships >= 15) throw new Error("You have used all fifteen ship pieces.");
      if (actionName === "development" && next.extensions.includes("cities_knights") && (!PROGRESS_DECKS[action.track] || !next.progressDecks[action.track]?.length || player.progressCards.length >= 4)) throw new Error("Choose a progress deck with cards available and room in your hand.");
      indexes.map(Number).sort((a,b) => b-a).forEach((index) => player.fishTokens.splice(index, 1));
      if (player.fishTokens.length < 7) player.fishReplacementAvailable = false;
      next.fishDiscard.push(...spent);
      if (actionName === "remove_robber") { next.board.robber = null; note(next, `${player.name} spent ${spent.reduce((sum,value)=>sum+value,0)} fish to chase away the robber.`, "build"); }
      else if (actionName === "remove_pirate") { next.board.pirate = null; note(next, `${player.name} spent ${spent.reduce((sum,value)=>sum+value,0)} fish to chase away the pirate.`, "build"); }
      else if (actionName === "steal") {
        const target = playerById(next, Number(action.targetId));
        if (!target || target.id === playerId || !cardTotal(target)) throw new Error("Choose another player who has cards.");
        const types = (next.extensions.includes("cities_knights") ? CARD_TYPES : RESOURCES).flatMap((type) => Array(getCardCount(target, type)).fill(type));
        const stolen = types[randomIndex(next, types.length)]; removeCards(target, stolen, 1); addCards(player, stolen, 1);
        note(next, `${player.name} spent fish to take a random card from ${target.name}.`, "trade");
      } else if (actionName === "resource") {
        player.resources[action.resource]++; next.bank[action.resource]--;
        note(next, `${player.name} spent fish to take one ${action.resource} from the bank.`, "trade");
      } else if (actionName === "road" || actionName === "ship") {
        next.freeRoads++; note(next, `${player.name} spent fish for one free ${actionName}.`, "build");
      } else if (actionName === "development") {
        if (next.extensions.includes("cities_knights")) {
          const deck = next.progressDecks[action.track]; const name = deck.pop();
          if (["printing", "constitution"].includes(name)) { player.scenarioVP++; note(next, `${player.name} gained a hidden progress point.`, "build"); }
          else player.progressCards.push({ name, track: action.track, turn: next.turn });
          note(next, `${player.name} spent fish to draw a ${action.track} progress card.`, "trade");
        } else { const type = next.devDeck.pop(); player.development.push({ type, boughtTurn: next.turn }); note(next, `${player.name} spent fish to draw a development card.`, "trade"); }
      }
      checkVictory(next); break;
    }
    case "replace_fish_token": {
      requireTurn(next, playerId);
      if (!isFishermen(next) || next.phase !== "main" || !player.fishReplacementAvailable || player.fishTokens.length !== 7) throw new Error("You may replace one fish token only when an overflow draw has offered the choice and you still hold seven.");
      if (player.fishExchangeUsedTurn === player.fishReplacementTurn) throw new Error("You already replaced a fish token this turn.");
      const index = Number(action.fishTokenIndex);
      if (!Number.isInteger(index) || index < 0 || index >= player.fishTokens.length) throw new Error("Choose a fish token to discard.");
      const discarded = player.fishTokens.splice(index, 1)[0];
      next.fishDiscard.push(discarded);
      player.fishReplacementAvailable = false;
      player.fishExchangeUsedTurn = player.fishReplacementTurn;
      const replacement = drawFishToken(next, player);
      player.fishReplacementTurn = null;
      if (replacement === null) throw new Error("The fish supply is empty.");
      note(next, `${player.name} replaced one fish token from the supply.`, "trade");
      break;
    }
    case "pass_old_boot": {
      requireTurn(next, playerId);
      if (!isFishermen(next) || next.phase !== "main" || !player.oldBoot) throw new Error("You may pass the Old Boot during your turn while you hold it.");
      const scores = next.players.map((entry) => visibleVictoryPoints(next, entry));
      const highest = Math.max(...scores); const uniquelyLeading = scores[playerId] === highest && scores.filter((score) => score === highest).length === 1;
      const targetId = Number(action.targetId); const target = playerById(next, targetId);
      if (uniquelyLeading || !target || target.id === playerId || visibleVictoryPoints(next, target) < visibleVictoryPoints(next, player)) throw new Error("The Old Boot can go only to a player with at least as many visible points, and its sole leader must keep it.");
      player.oldBoot = false; target.oldBoot = true;
      note(next, `${player.name} passed the Old Boot to ${target.name}.`, "trade"); checkVictory(next); break;
    }
    case "offer_trade": {
      requireTurn(next, playerId); if (next.phase !== "main" || next.dice === null) throw new Error("Roll and finish the robber step before trading.");
      const targetId = action.targetId === "anyone" ? "anyone" : Number(action.targetId); const target = targetId === "anyone" ? null : playerById(next, targetId);
      if (targetId === "anyone" ? next.players.filter((entry) => entry.id !== playerId).length === 0 : (!target || target.id === playerId)) throw new Error("Choose another player or offer the deal to everyone.");
      const giveCount = Number(action.giveCount); const getCount = Number(action.getCount);
      const tradeTypes = [...CARD_TYPES, ...((isRivers(next) || isExplorersPirates(next) || isBarbarianAttack(next)) ? ["coins"] : [])];
      if (!tradeTypes.includes(action.give) || !tradeTypes.includes(action.get) || action.give === action.get || !Number.isInteger(giveCount) || !Number.isInteger(getCount) || giveCount < 0 || getCount < 0 || giveCount + getCount === 0) throw new Error("Choose a valid trade offer with at least one card on either side.");
      if (getCardCount(player, action.give) < giveCount) throw new Error("You don't have enough cards to offer that trade.");
      next.offerSequence ??= next.offers.reduce((max, offer) => Math.max(max, Number(offer.id) || 0), 0) + 1;
      player.lastTradeOfferTurn = next.turn;
      next.offers.push({ id: next.offerSequence++, from: playerId, to: targetId, give: action.give, giveCount, get: action.get, getCount, ...(player.bot ? { expiresTurn: next.turn + next.players.length } : {}) });
      note(next, `${player.name} offered ${target?.name ?? "the table"} a trade.`, "trade"); break;
    }
    case "submit_caravan_vote": {
      if (!isCaravans(next) || next.phase !== "caravan_vote" || next.currentPlayer !== playerId) throw new Error("It is not your caravan vote.");
      const wool = Number(action.wool ?? 0); const grain = Number(action.grain ?? 0);
      if (!Number.isInteger(wool) || !Number.isInteger(grain) || wool < 0 || grain < 0 || player.resources.sheep < wool || player.resources.wheat < grain) throw new Error("Bid only wool or grain cards you hold.");
      const legal = legalCamelPaths(next);
      const edgeId = Number(action.edgeId);
      if (!legal.some((candidate) => candidate.edgeId === edgeId)) throw new Error("Choose an open path at the front of a caravan.");
      removeCards(player, "sheep", wool); removeCards(player, "wheat", grain);
      const vote = next.expansions.traders_barbarians.caravanVote;
      vote.bids.push({ playerId, wool, grain, votes: wool + grain, edgeId });
      vote.index++;
      if (vote.index >= vote.order.length) finishCaravanVote(next);
      else next.currentPlayer = vote.order[vote.index];
      break;
    }
    case "respond_trade": {
      if (next.phase === "paired_action") throw new Error("A paired player may trade with the bank, not another player.");
      const offer = next.offers.find((entry) => entry.id === action.offerId && (entry.to === playerId || (entry.to === "anyone" && entry.from !== playerId)));
      if (!offer) throw new Error("That trade offer has expired.");
      next.offers = next.offers.filter((entry) => entry.id !== action.offerId);
      if (action.accept) {
        const source = playerById(next, offer.from);
        if (getCardCount(source, offer.give) < offer.giveCount || getCardCount(player, offer.get) < offer.getCount) throw new Error("One of the players no longer has those cards.");
        removeCards(source, offer.give, offer.giveCount); addCards(player, offer.give, offer.giveCount);
        removeCards(player, offer.get, offer.getCount); addCards(source, offer.get, offer.getCount);
        if (isRivers(next) && (offer.give === "coins" || offer.get === "coins")) updateRiverWealth(next);
        note(next, `${source.name} and ${player.name} made a trade.`, "trade");
      } else note(next, `${player.name} declined a trade.`, "system");
      break;
    }
    case "end_turn": {
      requireTurn(next, playerId);
      if (next.phase === "paired_action") {
        const camelDue = Boolean(player.caravanDue); player.caravanDue = false;
        finishPairedAction(next, playerId);
        if (camelDue && !next.gameOver) startCaravanVote(next, playerId, { phase: next.phase, currentPlayer: next.currentPlayer });
      }
      else {
        if (next.phase !== "main" || next.dice === null) throw new Error("Resolve the current table step before ending your turn.");
        if (isExplorersPirates(next)) {
          next.phase = "movement";
          const swiftVoyage = Math.min(2, epAbilityCount(next, playerId, "swift_voyage"));
          for (const ship of player.ships) { ship.movementLeft = 4 + swiftVoyage; ship.routesVisitedThisTurn = [ship.edge]; ship.swiftVoyageBoostTurn = null; }
          note(next, `${player.name} begins the movement phase. Ships may move four routes, plus Swift Voyage bonuses, and settler ships may found settlements.`, "system");
        }
        else if (isBarbarianAttack(next)) {
          next.phase = "barbarian_movement";
          note(next, `${player.name} may move each knight up to three edges, then expel barbarians from the coast.`, "system");
        }
        else if (isMerchantTrains(next)) {
          if (player.builtThisActionPhase && next.expansions.traders_barbarians.merchantTrains.wagonSupply > 0) {
            player.builtThisActionPhase = false;
            startWagonVote(next, playerId);
          } else endTurn(next);
        }
        else if (next.extensions.includes("cities_knights") && player.progressCards.length > 4) next.phase = "progress_discard";
        else {
          const camelDue = Boolean(player.caravanDue); player.caravanDue = false;
          endTurn(next);
          if (camelDue && !next.gameOver) startCaravanVote(next, playerId, { phase: next.phase, currentPlayer: next.currentPlayer });
        }
      }
      break;
    }
    case "finish_movement": {
      requireTurn(next, playerId);
      if (!isExplorersPirates(next) || next.phase !== "movement") throw new Error("Finish the movement phase after your ships are done.");
      if (epHasLairs(next)) resolveExplorerLairs(next, player);
      endTurn(next);
      break;
    }
    case "submit_wagon_vote": {
      if (!isMerchantTrains(next) || next.phase !== "wagon_vote") throw new Error("There is no Merchant Trains wagon vote in progress.");
      const vote = next.expansions.traders_barbarians.merchantTrains.pendingVote;
      if (!vote || vote.order[vote.index] !== playerId || next.currentPlayer !== playerId) throw new Error("Wait for your place in the wagon vote.");
      const edgeId = Number(action.edgeId);
      const wool = Number(action.wool ?? 0);
      const wheat = Number(action.wheat ?? 0);
      if (!vote.legalEdges.includes(edgeId)) throw new Error("Choose one of the open edges shown for the wagon vote.");
      if (!Number.isInteger(wool) || !Number.isInteger(wheat) || wool < 0 || wheat < 0 || wool > player.resources.sheep || wheat > player.resources.wheat) throw new Error("Bid only wool and grain cards you hold.");
      player.resources.sheep -= wool; next.bank.sheep += wool;
      player.resources.wheat -= wheat; next.bank.wheat += wheat;
      vote.votes.push({ playerId, edgeId, wool, wheat });
      if (vote.index + 1 < vote.order.length) {
        vote.index++;
        next.currentPlayer = vote.order[vote.index];
        note(next, `${next.players.find((entry) => entry.id === next.currentPlayer).name} votes on the wagon placement.`, "system");
      } else finishWagonVote(next);
      break;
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
  next.actionHistory = [...(state.actionHistory ?? []), structuredClone(action)];
  return next;
}

export function getPlayerSummary(state, playerId) {
  const player = playerById(state, playerId);
  if (!player) return null;
  return { ...player, cardCount: Object.values(player.resources).reduce((a, b) => a + b, 0), roadLength: roadLength(state, player), victoryCards: player.development.filter((card) => card.type === "victory_point").length };
}
