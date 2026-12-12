import { canPay, getWonderChoices, COSTS, legalRoads, legalBridges, legalShips, legalShipMoves, legalExplorerSettleVertices, legalExplorerStarterShipEdges, legalExplorerPirateTiles, legalExplorerPirateBattleShips, legalExplorerCouncilDockEdges, legalVertices, legalKnightVertices, legalKnightRelocations, legalKnightRobberVertices, legalKnightPirateVertices, legalBarbarianKnightMoves, legalRobberTiles, legalRobberChaseTiles, legalPirateTiles, legalCamelPaths, longestTradeRoute, RESOURCES, COMMODITIES, RESOURCE_GLYPHS } from "./game.js?v=20261212k";
import { legalWagonPlacements, wagonBonusPointsAtVertex } from "./scenarios/merchant-trains.js?v=20261210f";

function cardTotal(player) { return [...RESOURCES, ...COMMODITIES].reduce((sum, type) => sum + (player.resources[type] ?? player.commodities?.[type] ?? 0), 0); }
function cardCount(player, type) { return RESOURCES.includes(type) ? player.resources[type] : type === "coins" ? player.coins ?? 0 : player.commodities?.[type] ?? 0; }
function epCargoFits(cargo = {}, kind) {
  const large = Number(Boolean(cargo.settler)) + Number((cargo.fish ?? 0) > 0);
  const small = (cargo.crews ?? 0) + (cargo.spices ?? 0);
  return ["settler", "fish"].includes(kind) ? large === 0 && small === 0 : large === 0 && small < 2;
}
function epShipTouchesHarbor(state, player, ship) {
  const edge = state.board.edges[ship.edge];
  return edge && [edge.a, edge.b].some((vertexId) => player.structures.some((building) => building.kind === "harbor" && building.vertex === vertexId));
}

function openSettlementSites(state) {
  return state.board.vertices.filter((vertex) => !state.players.some((p) => p.structures.some((building) => building.vertex === vertex.id))
    && !state.players.some((p) => p.knights?.some((knight) => knight.vertex === vertex.id))
    && !vertex.edges.some((edgeId) => {
      const edge = state.board.edges[edgeId];
      const other = edge.a === vertex.id ? edge.b : edge.a;
      return state.players.some((p) => p.structures.some((building) => building.vertex === other));
    }));
}

function roadThatOpensSite(state, player) {
  const sites = new Set(openSettlementSites(state).map((vertex) => vertex.id));
  const starts = new Set(player.structures.map((building) => building.vertex));
  for (const edgeId of [...player.roads, ...(player.bridges ?? [])]) {
    const edge = state.board.edges[edgeId];
    starts.add(edge.a); starts.add(edge.b);
  }
  for (const knight of player.knights ?? []) starts.add(knight.vertex);
  for (const vertexId of [...starts]) {
    if (state.players.some((entry) => entry.id !== player.id && (entry.structures.some((building) => building.vertex === vertexId) || entry.knights?.some((knight) => knight.vertex === vertexId)))) starts.delete(vertexId);
  }
  const queue = [...starts].map((vertexId) => ({ vertexId, path: [] }));
  const visited = new Map([...starts].map((vertexId) => [vertexId, 0]));
  let best = null;
  while (queue.length) {
    const current = queue.shift();
    if (sites.has(current.vertexId) && current.path.length) {
      const value = state.board.vertices[current.vertexId].tiles.reduce((sum, tileId) => sum + (state.board.tiles[tileId].number ? 6 - Math.abs(7 - state.board.tiles[tileId].number) : 0), 0);
      const score = (value + 1) / current.path.length;
      if (!best || score > best.score) best = { edgeId: current.path[0], score };
    }
    for (const edgeId of state.board.vertices[current.vertexId].edges) {
      const edge = state.board.edges[edgeId];
      if (!edge.tiles.some((tileId) => state.board.tiles[tileId].terrain !== "sea")) continue;
      if (state.expansions.traders_barbarians?.scenario === "barbarian_attack" && edge.tiles.some((tileId) => state.board.tiles[tileId].conquered)) continue;
      if (!current.path.length && !legalRoads(state, player.id).includes(edgeId)) continue;
      const other = edge.a === current.vertexId ? edge.b : edge.a;
      const owner = state.players.find((entry) => entry.roads.includes(edgeId) || entry.bridges?.includes(edgeId));
      if (!owner && state.board.bridgeSites?.includes(edgeId)) continue;
      if (owner && owner.id !== player.id) continue;
      if (state.players.some((entry) => (entry.ships ?? []).some((ship) => ship.edge === edgeId))) continue;
      if (state.players.some((entry) => entry.id !== player.id && entry.knights?.some((knight) => knight.vertex === current.vertexId || knight.vertex === (edge.a === current.vertexId ? edge.b : edge.a)))) continue;
      if (!owner && current.path.length >= 15 - player.pieces.roads) continue;
      if (state.players.some((entry) => entry.id !== player.id && entry.structures.some((building) => building.vertex === other))) continue;
      const nextLength = current.path.length + (owner ? 0 : 1);
      if (visited.has(other) && visited.get(other) <= nextLength) continue;
      visited.set(other, nextLength);
      queue.push({ vertexId: other, path: owner ? current.path : [...current.path, edgeId] });
    }
  }
  return best;
}

function currentGoal(state, player) {
  if (state.extensions.includes("explorers_pirates")) {
    const mission = state.expansions.explorers_pirates?.mission;
    const hasLairs = ["pirate_lairs", "fish_for_catan", "spices_for_catan", "explorers_pirates"].includes(mission);
    const crewInPlay = player.ships.reduce((sum, ship) => sum + (ship.cargo?.crews ?? 0), 0)
      + player.structures.reduce((sum, building) => sum + (building.kind === "harbor" ? building.cargo?.crews ?? 0 : 0), 0)
      + Object.values(state.expansions.explorers_pirates?.pirateLairs ?? {}).reduce((sum, lair) => sum + lair.crews.filter((crew) => crew.playerId === player.id).length, 0)
      + state.board.tiles.reduce((sum, tile) => sum + Number(tile.spiceCrewOwners?.includes(player.id) ?? false), 0);
    const loadableCrew = player.structures.some((building) => building.kind === "harbor" && epCargoFits(building.cargo, "crew"))
      || player.ships.some((ship) => epShipTouchesHarbor(state, player, ship) && epCargoFits(ship.cargo, "crew"));
    if (hasLairs && crewInPlay < 3 && (player.crewSupply ?? 0) > 0 && loadableCrew) return { kind: "crew", cost: COSTS.crew };
    const settlerInTransit = player.ships.some((ship) => ship.cargo?.settler)
      || player.structures.some((building) => building.kind === "harbor" && building.cargo?.settler);
    const settlerDestination = player.structures.some((building) => building.kind === "harbor" && epCargoFits(building.cargo, "settler"))
      || player.ships.some((ship) => epShipTouchesHarbor(state, player, ship) && epCargoFits(ship.cargo, "settler"));
    if (player.pieces.settlers > 0 && !settlerInTransit) return settlerDestination ? { kind: "settler", cost: COSTS.settlement } : { kind: "ship", cost: COSTS.ship };
    const sites = legalVertices(state, player.id);
    if (player.pieces.settlements < 5 && sites.length) return { kind: "settlement", cost: COSTS.settlement };
    const road = roadThatOpensSite(state, player);
    if (road && player.pieces.roads < 15) return { kind: "road", cost: COSTS.road, road };
    return null;
  }
  const legalSpots = legalVertices(state, player.id);
  if (player.pieces.settlements < 5) {
    if (legalSpots.length) return { kind: "settlement", cost: COSTS.settlement };
    const road = roadThatOpensSite(state, player);
    if (road && player.pieces.roads < 15) return { kind: "road", cost: COSTS.road, road };
  }
  if (player.structures.some((building) => building.kind === "settlement") && player.pieces.cities < 4) return { kind: "city", cost: COSTS.city };
  if (state.devDeck.length) return { kind: "development", cost: COSTS.development };
  if (player.pieces.settlements < 5 && legalSpots.length) return { kind: "settlement", cost: COSTS.settlement };
  return null;
}

function bankRatio(state, player, resource) {
  let ratio = Number(state.settings.tradeRatio ?? 4);
  for (const port of state.board.ports ?? []) {
    const edge = state.board.edges[port.edge];
    if (!edge || ![edge.a, edge.b].some((vertexId) => player.structures.some((building) => {
      if (building.vertex !== vertexId) return false;
      const adjacentTiles = state.board.vertices[vertexId]?.tiles ?? [];
      return !adjacentTiles.length || !adjacentTiles.every((tileId) => state.board.tiles[tileId].conquered);
    }))) continue;
    if (port.resource === resource) ratio = Math.min(ratio, 2);
    else if (!port.resource) ratio = Math.min(ratio, 3);
  }
  return ratio;
}

function bankTradeForGoal(state, player, goal) {
  if (!goal) return null;
  const shortages = Object.entries(goal.cost).filter(([resource, needed]) => player.resources[resource] < needed)
    .sort((a, b) => (player.resources[a[0]] - a[1]) - (player.resources[b[0]] - b[1]));
  for (const [get] of shortages) {
    if ((state.bank[get] ?? 0) < 1) continue;
    const donors = RESOURCES.map((give) => ({ give, ratio: bankRatio(state, player, give) }))
      .filter(({ give, ratio }) => give !== get && player.resources[give] >= ratio)
      .filter(({ give, ratio }) => player.resources[give] - ratio >= (goal.cost[give] ?? 0))
      .sort((a, b) => (player.resources[b.give] - b.ratio) - (player.resources[a.give] - a.ratio));
    if (donors[0]) return { type: "bank_trade", give: donors[0].give, amount: donors[0].ratio, get };
  }
  return null;
}

function routeExtensionContext(state, player) {
  const before = longestTradeRoute(state, player.id);
  const target = Number(state.settings.target ?? 10);
  if (before < 3 && player.points < target - 3) return null;
  const rivalLength = Math.max(0, ...state.players.filter((entry) => entry.id !== player.id).map((entry) => longestTradeRoute(state, entry.id)));
  return { before, claimTarget: Math.max(5, rivalLength + 1) };
}

function routeExtensionCandidate(state, player, action, context) {
  const projected = structuredClone(state);
  const projectedPlayer = projected.players.find((entry) => entry.id === player.id);
  if (action.type === "build_road") projectedPlayer.roads.push(action.edgeId);
  else if (action.type === "build_ship") projectedPlayer.ships.push({ edge: action.edgeId, builtTurn: projected.turn });
  else if (action.type === "move_ship") {
    const ship = projectedPlayer.ships.find((entry) => entry.edge === action.fromEdge);
    if (!ship) return null;
    ship.edge = action.toEdge;
  }
  const after = longestTradeRoute(projected, player.id);
  if (after <= context.before || after < context.claimTarget - 1) return null;
  return { ...action, score: after >= context.claimTarget ? 15 + Math.min(2, after - context.before) : 3 + Math.min(1, after - context.before) };
}

function playerTradeForGoal(state, player, goal) {
  if (!goal || state.offers.some((offer) => offer.from === player.id) || player.lastTradeOfferTurn === state.turn) return null;
  const shortages = Object.entries(goal.cost).filter(([resource, count]) => player.resources[resource] < count)
    .sort((a, b) => (player.resources[a[0]] - a[1]) - (player.resources[b[0]] - b[1]));
  const candidates = [];
  for (const [get, needed] of shortages) {
    const missing = needed - player.resources[get];
    for (const target of state.players.filter((entry) => entry.id !== player.id)) {
      const targetGoal = currentGoal(state, target);
      const targetReserve = targetGoal?.cost[get] ?? 1;
      if (target.resources[get] <= targetReserve) continue;
      for (const give of RESOURCES) {
        if (give === get || player.resources[give] <= (goal.cost[give] ?? 0)) continue;
        const targetNeed = targetGoal
          ? Math.max(0, (targetGoal.cost[give] ?? 0) - target.resources[give])
          : Math.max(0, 2 - target.resources[give]);
        if (!targetNeed) continue;
        candidates.push({
          target,
          give,
          get,
          score: missing * 4 + targetNeed * 3
            + Math.min(2, player.resources[give] - (goal.cost[give] ?? 0)) * 0.1
            + (target.bot ? 0 : 1),
        });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score || a.target.id - b.target.id);
  const best = candidates[0];
  return best ? { type: "offer_trade", targetId: best.target.id, give: best.give, giveCount: 1, get: best.get, getCount: 1 } : null;
}

function acceptsTrade(state, player, offer) {
  if (offer.giveCount < 1 || offer.getCount < 0 || cardCount(player, offer.get) < offer.getCount) return false;
  if (offer.getCount === 0) return true;
  const goal = currentGoal(state, player);
  if (!goal) return false;
  if (offer.get === "coins" && cardCount(player, "coins") < offer.getCount) return false;
  const needBefore = Math.max(0, (goal.cost[offer.give] ?? 0) - cardCount(player, offer.give));
  const needAfter = Math.max(0, (goal.cost[offer.give] ?? 0) - (cardCount(player, offer.give) + offer.giveCount));
  if (cardCount(player, offer.get) - offer.getCount < (goal.cost[offer.get] ?? 0)) return false;
  return needAfter < needBefore || (offer.give === "coins" && state.expansions.traders_barbarians?.scenario === "rivers" && player.coins > 3);
}

function availableBuilds(state, player) {
  const candidates = [];
  const explorersPirates = state.extensions.includes("explorers_pirates");
  if (!explorersPirates && player.pieces.cities < 4 && canPay(player, "city")) {
    const settlement = player.structures.find((building) => building.kind === "settlement");
    if (settlement) candidates.push({ type: "build_city", vertexId: settlement.vertex, score: 11 });
  }
  if (player.pieces.settlements < 5 && canPay(player, "settlement")) {
    const spots = legalVertices(state, player.id);
    const ranked = spots.map((vertexId) => ({ vertexId, score: state.board.vertices[vertexId].tiles.reduce((sum, tileId) => sum + (state.board.tiles[tileId].number ? 6 - Math.abs(7 - state.board.tiles[tileId].number) : 0), 0) })).sort((a, b) => b.score - a.score);
    const best = player.difficulty === "easy" ? ranked[Math.floor(Math.random() * Math.min(3, ranked.length))] : ranked[0];
    if (best) candidates.push({ type: "build_settlement", vertexId: best.vertexId, score: 13 + best.score * 0.08 });
  }
  if (explorersPirates) {
    if (player.pieces.harbors < 4 && canPay(player, "harbor")) {
      const building = player.structures.find((entry) => entry.kind === "settlement" && state.board.vertices[entry.vertex].edges.some((edgeId) => state.board.edges[edgeId].tiles.some((tileId) => state.board.tiles[tileId].terrain === "sea")));
      if (building) candidates.push({ type: "build_harbor", vertexId: building.vertex, score: player.pieces.harbors < 2 ? 10 : 5 });
    }
    const settlerInTransit = player.ships.some((ship) => ship.cargo?.settler)
      || player.structures.some((building) => building.kind === "harbor" && building.cargo?.settler);
    if (player.pieces.settlers > 0 && canPay(player, "settlement") && !settlerInTransit) {
      for (const harbor of player.structures.filter((building) => building.kind === "harbor" && epCargoFits(building.cargo, "settler"))) {
        candidates.push({ type: "build_settler", vertexId: harbor.vertex, score: 18 });
      }
      for (const ship of player.ships) {
        if (epShipTouchesHarbor(state, player, ship) && epCargoFits(ship.cargo, "settler")) candidates.push({ type: "build_settler", edgeId: ship.edge, score: 18 });
      }
    }
    if (!settlerInTransit && player.pieces.settlers > 0 && player.pieces.ships < 3 && canPay(player, "ship")) {
      const edgeId = legalShips(state, player.id)[0];
      if (edgeId !== undefined) candidates.push({ type: "build_ship", edgeId, score: 12 });
    }
  }
  const legalSpots = legalVertices(state, player.id);
  const road = roadThatOpensSite(state, player);
  if ((!legalSpots.length || player.pieces.settlements >= 5) && road && (canPay(player, "road") || state.freeRoads > 0)) {
    candidates.push({ type: "build_road", edgeId: road.edgeId, score: 6 + road.score * 0.05 });
  }
  if (state.expansions.traders_barbarians?.scenario === "rivers" && canPay(player, "bridge")) {
    const bridge = legalBridges(state, player.id)[0];
    if (bridge !== undefined) candidates.push({ type: "build_bridge", edgeId: bridge, score: 8.5 });
  }
  if (!explorersPirates && canPay(player, "development") && state.devDeck.length) {
    const nearVictory = player.points >= Number(state.settings.target ?? 10) - 3;
    candidates.push({ type: "buy_development", score: (player.difficulty === "hard" ? 7 : player.difficulty === "easy" ? 3 : 4) + (nearVictory ? 4 : 0) });
  }
  if (state.extensions.includes("cities_knights")) {
    const basicOnBoard = player.knights.filter((knight) => knight.strength === 1).length;
    if (player.pieces.knights > 0 && basicOnBoard < 2 && canPay(player, "knight")) {
      const vertexId = legalKnightVertices(state, player.id).map((id) => ({ id, value: state.board.vertices[id].tiles.reduce((sum, tileId) => sum + (state.board.tiles[tileId].number ? 6 - Math.abs(7 - state.board.tiles[tileId].number) : 0), 0) })).sort((a, b) => b.value - a.value)[0]?.id;
      if (vertexId !== undefined) candidates.push({ type: "build_knight", vertexId, score: 10 + (state.barbarianPosition >= 4 ? 4 : 0) });
    }
    const inactive = player.knights.filter((knight) => !knight.active).sort((a, b) => b.strength - a.strength)[0];
    if (inactive && canPay(player, "activate_knight")) candidates.push({ type: "activate_knight", vertexId: inactive.vertex, score: state.barbarianPosition >= 3 ? 12 : 7 });
    if (player.structures.some((building) => building.kind === "city")) for (const [track, commodity] of [["science", "paper"], ["trade", "cloth"], ["politics", "coin"]]) {
      const level = player.progressTracks[track] ?? 0;
      if (level < 5 && player.commodities[commodity] >= level + 1 && (level < 3 || player.structures.some((building) => building.kind === "city" && !building.metropolis))) candidates.push({ type: "improve_city", track, score: 7 + level });
    }
  }
  const routeContext = routeExtensionContext(state, player);
  if (routeContext && player.pieces.roads < 15 && (canPay(player, "road") || state.freeRoads > 0)) {
    for (const edgeId of legalRoads(state, player.id)) {
      const extension = routeExtensionCandidate(state, player, { type: "build_road", edgeId }, routeContext);
      if (extension) candidates.push(extension);
    }
  }
  if (state.extensions.includes("seafarers")) {
    const legal = legalShips(state, player.id);
    const remote = state.board.tiles.filter((tile) => tile.islandId && !tile.homeIsland);
    if (legal.length && remote.length && player.pieces.ships < 15 && (canPay(player, "ship") || state.freeRoads > 0)) {
      const hasRemoteSettlement = player.structures.some((building) => remote.some((tile) => tile.vertices.includes(building.vertex)));
      if (!hasRemoteSettlement) {
        const distance = (vertexId) => {
          const vertex = state.board.vertices[vertexId];
          return Math.min(...remote.flatMap((tile) => tile.vertices.map((id) => Math.hypot(vertex.x - state.board.vertices[id].x, vertex.y - state.board.vertices[id].y))));
        };
        const best = legal.map((edgeId) => {
          const edge = state.board.edges[edgeId];
          const landfall = [edge.a, edge.b].some((vertexId) => remote.some((tile) => tile.vertices.includes(vertexId)));
          return { edgeId, landfall, distance: Math.min(distance(edge.a), distance(edge.b)) };
        }).sort((a, b) => Number(b.landfall) - Number(a.landfall) || a.distance - b.distance)[0];
        candidates.push({ type: "build_ship", edgeId: best.edgeId, score: 10 + (best.landfall ? 5 : 0) - best.distance * 0.02 });
      }
    }
    if (routeContext && player.pieces.ships < 15 && (canPay(player, "ship") || state.freeRoads > 0)) {
      for (const edgeId of legalShips(state, player.id)) {
        const extension = routeExtensionCandidate(state, player, { type: "build_ship", edgeId }, routeContext);
        if (extension) candidates.push(extension);
      }
    }
    if (routeContext) for (const move of legalShipMoves(state, player.id)) {
      const extension = routeExtensionCandidate(state, player, { ...move, type: "move_ship" }, routeContext);
      if (extension) candidates.push(extension);
    }
  }
  return candidates;
}

function incomingOfferAction(state, player) {
  const offer = state.offers.find((entry) => entry.to === player.id || (entry.to === "anyone" && entry.from !== player.id));
  if (!offer) return null;
  return { type: "respond_trade", offerId: offer.id, accept: acceptsTrade(state, player, offer) };
}

function fishPayment(player, cost) {
  let best = null;
  const tokens = player.fishTokens ?? [];
  for (let mask = 1; mask < (1 << tokens.length); mask++) {
    const indexes = tokens.map((_, index) => index).filter((index) => mask & (1 << index));
    const total = indexes.reduce((sum, index) => sum + tokens[index], 0);
    if (total < cost) continue;
    if (!best || total < best.total || (total === best.total && indexes.length < best.indexes.length)) best = { indexes, total };
  }
  return best?.indexes ?? null;
}

function fishermenAction(state, player) {
  if (!state.extensions.includes("traders_barbarians") || state.expansions.traders_barbarians?.scenario !== "fishermen" || !["main", "paired_action"].includes(state.phase)) return null;
  const goal = currentGoal(state, player);
  const payment = (cost) => fishPayment(player, cost);
  const shortage = Object.entries(goal?.cost ?? {}).filter(([resource,count]) => player.resources[resource] < count && state.bank[resource] > 0)
    .sort((a,b) => (player.resources[a[0]]-a[1])-(player.resources[b[0]]-b[1]))[0]?.[0];
  if (shortage && payment(4)) return { type: "fish_action", fishAction: "resource", resource: shortage, fishTokenIndexes: payment(4), playerId: player.id };
  const victims = state.players.filter((entry) => entry.id !== player.id && cardTotal(entry) > 0).sort((a,b) => cardTotal(b)-cardTotal(a));
  if (victims.length && payment(3) && (player.difficulty !== "easy" || player.fishTokens.reduce((sum,value)=>sum+value,0) > 5)) return { type: "fish_action", fishAction: "steal", targetId: victims[0].id, fishTokenIndexes: payment(3), playerId: player.id };
  if (state.board.robber !== null && payment(2) && state.board.tiles[state.board.robber]?.vertices.some((vertexId) => player.structures.some((building) => building.vertex === vertexId))) {
    return { type: "fish_action", fishAction: "remove_robber", fishTokenIndexes: payment(2), playerId: player.id };
  }
  if (payment(5) && player.pieces.roads < 15) {
    const road = roadThatOpensSite(state, player);
    if (road && (!canPay(player, "road") || player.difficulty === "hard")) return { type: "fish_action", fishAction: "road", fishTokenIndexes: payment(5), playerId: player.id };
  }
  if (payment(7) && (state.extensions.includes("cities_knights") ? player.progressCards.length < 4 && ["science","trade","politics"].some((track)=>state.progressDecks[track]?.length) : state.devDeck.length)) {
    const track = ["science","trade","politics"].find((id)=>state.progressDecks?.[id]?.length);
    return { type: "fish_action", fishAction: "development", track, fishTokenIndexes: payment(7), playerId: player.id };
  }
  return null;
}

function chooseSetupSpot(state, playerId) {
  const spots = legalVertices(state, playerId, true);
  const ranked = spots.map((vertexId) => ({ vertexId, score: state.board.vertices[vertexId].tiles.reduce((sum, tileId) => {
    const tile = state.board.tiles[tileId];
    return sum + (tile.number ? 6 - Math.abs(7 - tile.number) : 0);
  }, 0) })).sort((a, b) => b.score - a.score);
  return ranked.length ? ranked[Math.floor(Math.random() * Math.min(2, ranked.length))] : null;
}

export function chooseBotAction(state, playerId) {
  const player = state.players.find((entry) => entry.id === playerId);
  if (!player?.bot || state.gameOver) return null;

  if (state.settings.seafarersScenario === "wonders_of_catan" && state.extensions.includes("seafarers")
    && state.currentPlayer === playerId && ["main", "paired_action", "between_build"].includes(state.phase)
    && (state.phase !== "main" || state.dice !== null)) {
    const choices = getWonderChoices(state, playerId);
    if (player.wonder) {
      const ownWonder = choices.find((wonder) => wonder.id === player.wonder.id);
      if (ownWonder?.canBuildLevel) return { type: "build_wonder_level", playerId };
    } else {
      const eligible = choices.filter((wonder) => wonder.canStart);
      if (eligible.length) return { type: "start_wonder", playerId, wonderId: eligible[0].id };
    }
  }

  const barbarianScenario = state.expansions.traders_barbarians?.scenario === "barbarian_attack";
  if (state.expansions.traders_barbarians?.scenario === "merchant_trains") {
    if (state.phase === "wagon_vote" && state.currentPlayer === playerId) {
      const legal = state.expansions.traders_barbarians.merchantTrains.pendingVote?.legalEdges ?? legalWagonPlacements(state);
      const ranked = legal.map((edgeId) => {
        const edge = state.board.edges[edgeId];
        const createsBonus = [edge.a, edge.b].some((vertexId) => wagonBonusPointsAtVertex(state, vertexId) === 0
          && state.board.vertices[vertexId].edges.filter((id) => state.expansions.traders_barbarians.merchantTrains.wagons.some((wagon) => wagon.edgeId === id)).length === 1
          && state.players.some((entry) => entry.structures.some((building) => building.vertex === vertexId)));
        const extendsRoad = state.players.some((entry) => entry.roads.some((id) => state.board.edges[id].a === edge.a || state.board.edges[id].b === edge.a || state.board.edges[id].a === edge.b || state.board.edges[id].b === edge.b));
        return { edgeId, score: Number(createsBonus) * 8 + Number(extendsRoad) * 2 - Number(state.expansions.traders_barbarians.merchantTrains.startingEdges.includes(edgeId)) * 0.2 };
      }).sort((a, b) => b.score - a.score || a.edgeId - b.edgeId);
      const chosen = ranked[0];
      if (!chosen) return null;
      const canBid = player.difficulty === "hard" && chosen.score >= 8 ? 1 : 0;
      return { type: "submit_wagon_vote", playerId, edgeId: chosen.edgeId, wool: Math.min(canBid, player.resources.sheep), wheat: 0 };
    }
  }
  if (state.extensions.includes("explorers_pirates") && ["ep_pirate_move", "ep_pirate_place"].includes(state.phase) && state.currentPlayer === playerId) {
    const tiles = legalExplorerPirateTiles(state);
    const target = tiles.map((tileId) => {
      const edgeIds = new Set(state.board.tiles[tileId].edges);
      const rivalShips = state.players.filter((entry) => entry.id !== playerId && entry.ships.some((ship) => edgeIds.has(ship.edge)));
      return { tileId, value: rivalShips.reduce((sum, rival) => sum + Object.values(rival.resources).reduce((a, b) => a + b, 0) + Number(rival.coins > 0), 0) };
    }).sort((a, b) => b.value - a.value)[0];
    return target ? { type: state.phase === "ep_pirate_place" ? "place_ep_pirate" : "move_ep_pirate", playerId, tileId: target.tileId } : null;
  }
  if (barbarianScenario && state.phase === "barbarian_card" && state.pendingBarbarianCard?.playerId === playerId) {
    const coastal = state.board.coastalOrder.map((tileId) => state.board.tiles[tileId]);
    const card = state.pendingBarbarianCard.type;
    if (card === "capture") {
      const tile = coastal.filter((entry) => entry.barbarianCount > 0).sort((a, b) => Number(b.conquered) - Number(a.conquered) || b.barbarianCount - a.barbarianCount)[0];
      return tile ? { type: "resolve_barbarian_card", playerId, tileId: tile.id } : null;
    }
    if (card === "knighthood" || card === "swift_knight") {
      if (player.pieces.knights <= 0) return { type: "resolve_barbarian_card", playerId, skip: true };
      const occupied = new Set(state.players.flatMap((entry) => entry.barbarianKnights.map((knight) => knight.edge)));
      const edges = card === "knighthood" ? state.board.tiles[state.board.castleHexId].edges : state.board.edges.map((edge) => edge.id);
      const edgeId = edges.find((id) => !occupied.has(id));
      return edgeId === undefined ? null : { type: "resolve_barbarian_card", playerId, edgeId };
    }
    if (card === "treason") {
      const canUseSupply = (state.expansions.traders_barbarians.barbarianSupply ?? 0) > 0;
      const destinations = coastal.filter((tile) => !tile.conquered && tile.barbarianCount < 3).sort((a, b) => a.barbarianCount - b.barbarianCount);
      for (let first = 0; first < destinations.length; first++) for (let second = first + 1; second < destinations.length; second++) {
        const destinationPair = [destinations[first], destinations[second]];
        const sourceOptions = coastal.filter((tile) => !destinationPair.some((destination) => destination.id === tile.id)).sort((a, b) => b.barbarianCount - a.barbarianCount);
        const occupiedSources = sourceOptions.filter((tile) => tile.barbarianCount > 0);
        if (occupiedSources.length >= 2 || canUseSupply) {
          const sources = [...occupiedSources, ...sourceOptions.filter((tile) => tile.barbarianCount === 0)].slice(0, 2);
          return { type: "resolve_barbarian_card", playerId, sourceTileIds: sources.map((tile) => tile.id), destinationTileIds: destinationPair.map((tile) => tile.id) };
        }
      }
      return { type: "resolve_barbarian_card", playerId, skip: true };
    }
  }

  if (barbarianScenario && state.phase === "barbarian_movement" && state.currentPlayer === playerId) {
    const coastal = state.board.coastalOrder.map((tileId) => state.board.tiles[tileId]).filter((tile) => tile.barbarianCount > 0);
    const knightOptions = player.barbarianKnights.filter((knight) => knight.movedTurn !== state.turn).flatMap((knight) => {
      const ordinary = legalBarbarianKnightMoves(state, playerId, knight.edge, 3);
      const fast = player.resources.wheat > 0 ? legalBarbarianKnightMoves(state, playerId, knight.edge, 5) : [];
      const scoreMove = (move, fastMove) => {
        const scoring = coastal.reduce((sum, tile) => {
          const before = player.barbarianKnights.filter((unit) => tile.edges.includes(unit.edge)).length;
          const after = before + Number(tile.edges.includes(move.toEdge)) - Number(tile.edges.includes(knight.edge));
          const beforeWin = before > tile.barbarianCount;
          const afterWin = after > tile.barbarianCount;
          return sum + (afterWin ? 10 : 0) - (beforeWin ? 10 : 0) + Math.min(after, tile.barbarianCount) * 0.5;
        }, 0);
        const leavesCastle = state.board.tiles[state.board.castleHexId].edges.includes(knight.edge) ? 8 : 0;
        const approachesCoast = coastal.some((tile) => tile.edges.includes(move.toEdge)) ? 2 : 0;
        return scoring + leavesCastle + approachesCoast - (fastMove ? 1 : 0);
      };
      return [
        ...ordinary.map((move) => ({ ...move, fast: false })),
        ...fast.filter((move) => move.steps > 3).map((move) => ({ ...move, fast: true })),
      ].map((move) => ({ ...move, score: scoreMove(move, move.fast) }));
    }).sort((a, b) => b.score - a.score || a.steps - b.steps);
    if (knightOptions[0] && knightOptions[0].score > 0) {
      const move = knightOptions[0];
      return { type: "move_barbarian_knight", playerId, fromEdge: move.fromEdge, toEdge: move.toEdge, fast: move.fast };
    }
    return { type: "finish_barbarian_movement", playerId };
  }

  if (state.phase === "knight_displace" && state.pendingKnightDisplacement?.playerId === playerId) {
    const destinations = legalKnightRelocations(state, playerId, state.pendingKnightDisplacement.fromVertex);
    return destinations.length ? { type: "relocate_displaced_knight", playerId, toVertex: destinations[0] } : null;
  }

  if (state.extensions.includes("explorers_pirates") && state.phase === "movement" && state.currentPlayer === playerId) {
    const expansion = state.expansions.explorers_pirates;
    const mission = expansion?.mission;
    const pirateLairs = ["pirate_lairs", "fish_for_catan", "spices_for_catan", "explorers_pirates"].includes(mission);
    const fishMission = ["fish_for_catan", "spices_for_catan", "explorers_pirates"].includes(mission);
    const spiceMission = ["spices_for_catan", "explorers_pirates"].includes(mission);
    const swiftVoyageCount = spiceMission ? state.board.tiles.filter((tile) => tile.feature === "spice_farm" && tile.missionAbility === "swift_voyage" && tile.spiceCrewOwners?.includes(playerId)).length : 0;
    if (fishMission && expansion.fishRollTurn !== state.turn) return { type: "roll_ep_fish", playerId };
    for (const ship of player.ships) {
      if (!epShipTouchesHarbor(state, player, ship)) continue;
      const edge = state.board.edges[ship.edge];
      const harbor = player.structures.find((building) => building.kind === "harbor" && [edge.a, edge.b].includes(building.vertex));
      const cargo = harbor?.cargo;
      if (!cargo) continue;
      const kinds = [
        ["settler", Boolean(cargo.settler)],
        ["crew", pirateLairs && (cargo.crews ?? 0) > 0],
        ["fish", fishMission && (cargo.fish ?? 0) > 0],
        ["spices", spiceMission && (cargo.spices ?? 0) > 0],
      ];
      for (const [kind, available] of kinds) {
        if (available && epCargoFits(ship.cargo, kind)) return { type: "transfer_ep_cargo", playerId, edgeId: ship.edge, vertexId: harbor.vertex, kind, direction: "load" };
      }
    }
    if (swiftVoyageCount > 0 && (player.resources.sheep ?? 0) > 0) {
      const dockEdges = new Set(legalExplorerCouncilDockEdges(state));
      const loadedShip = player.ships.find((ship) => (ship.cargo?.fish || ship.cargo?.spices) && (ship.movementLeft ?? 0) <= 2 && ship.swiftVoyageBoostTurn !== state.turn && (ship.movementLeft ?? 0) + Math.max(0, (ship.routesVisitedThisTurn?.length ?? 1) - 1) + 2 <= 8 && !dockEdges.has(ship.edge));
      if (loadedShip) return { type: "boost_ep_ship", playerId, edgeId: loadedShip.edge };
    }
    if (fishMission) {
      for (const ship of player.ships) {
        const edge = state.board.edges[ship.edge];
        const atCouncil = legalExplorerCouncilDockEdges(state).includes(ship.edge);
        if (atCouncil && (ship.cargo?.fish || ship.cargo?.spices)) return { type: "deliver_ep_cargo", playerId, edgeId: ship.edge };
      }
      for (const ship of player.ships) {
        const edge = state.board.edges[ship.edge];
        if (epCargoFits(ship.cargo, "fish")) {
          const shoalId = edge.tiles.find((tileId) => state.board.tiles[tileId].feature === "fish_shoal" && state.board.tiles[tileId].fishHaul);
          if (shoalId !== undefined) return { type: "load_ep_fish", playerId, edgeId: ship.edge, tileId: shoalId };
        }
        if (spiceMission && epCargoFits(ship.cargo, "spices")) {
          const farmId = edge.tiles.find((tileId) => { const tile = state.board.tiles[tileId]; return tile.feature === "spice_farm" && tile.spiceCrewOwners?.includes(playerId) && !tile.spiceSackOwners?.includes(playerId) && (tile.spiceSacks ?? 0) > 0; });
          if (farmId !== undefined) return { type: "load_ep_spice", playerId, edgeId: ship.edge, tileId: farmId };
        }
      }
    }
    if (pirateLairs) {
      const battleShip = legalExplorerPirateBattleShips(state, playerId)[0];
      if (battleShip) return { type: "chase_ep_pirate", playerId, edgeId: battleShip.edge };
      for (const ship of player.ships.filter((entry) => (entry.cargo?.crews ?? 0) > 0)) {
        const targetTileId = state.board.edges[ship.edge].tiles.find((tileId) => {
          const tile = state.board.tiles[tileId];
          const lair = expansion.pirateLairs?.[tileId];
          const revealed = expansion.revealedTiles.includes(tileId);
          return revealed && ((lair && !lair.captured && lair.crews.length < 3) || (spiceMission && tile.feature === "spice_farm" && !tile.spiceCrewOwners?.includes(playerId)));
        });
        if (targetTileId !== undefined) return { type: "unload_ep_crew", playerId, edgeId: ship.edge, tileId: targetTileId };
      }
    }
    const settlements = legalExplorerSettleVertices(state, playerId);
    if (settlements.length) return { type: "found_settlement", playerId, vertexId: settlements[0] };
    const moves = legalShipMoves(state, playerId).filter((move) => {
      const ship = player.ships.find((entry) => entry.edge === move.fromEdge);
      return !(ship?.routesVisitedThisTurn ?? [move.fromEdge]).includes(move.toEdge);
    });
    const carrying = new Set(player.ships.filter((ship) => ship.cargo?.settler).map((ship) => ship.edge));
    const unseen = state.board.tiles.filter((tile) => tile.islandId && !tile.homeIsland && !(state.expansions.explorers_pirates?.revealedTiles ?? []).includes(tile.id));
    const fishTargets = fishMission ? state.board.tiles.filter((tile) => tile.feature === "fish_shoal" && tile.fishHaul && expansion.revealedTiles.includes(tile.id)) : [];
    const councilDockPoints = legalExplorerCouncilDockEdges(state).map((edgeId) => { const edge = state.board.edges[edgeId]; return { x: (state.board.vertices[edge.a].x + state.board.vertices[edge.b].x) / 2, y: (state.board.vertices[edge.a].y + state.board.vertices[edge.b].y) / 2 }; });
    const candidates = moves.map((move) => {
      const edge = state.board.edges[move.toEdge];
      const reveals = (edge.tiles ?? []).some((tileId) => unseen.some((tile) => tile.id === tileId));
      const middleX = (state.board.vertices[edge.a].x + state.board.vertices[edge.b].x) / 2;
      const middleY = (state.board.vertices[edge.a].y + state.board.vertices[edge.b].y) / 2;
      const distance = unseen.length ? Math.min(...unseen.map((tile) => Math.hypot(middleX - tile.x, middleY - tile.y))) : 0;
      const ship = player.ships.find((entry) => entry.edge === move.fromEdge);
      const carryingCrew = pirateLairs && (ship?.cargo?.crews ?? 0) > 0;
      const lairs = pirateLairs ? state.board.tiles.filter((tile) => tile.feature === "lair" && !state.expansions.explorers_pirates.pirateLairs?.[tile.id]?.captured) : [];
      const spiceFarms = spiceMission ? state.board.tiles.filter((tile) => tile.feature === "spice_farm" && !tile.spiceCrewOwners?.includes(playerId)) : [];
      const missionTargets = spiceFarms.length ? spiceFarms : lairs;
      const targetDistance = carryingCrew && missionTargets.length ? Math.min(...missionTargets.map((tile) => Math.hypot(middleX - tile.x, middleY - tile.y))) : 0;
      const carryingCargo = (ship?.cargo?.fish ?? 0) > 0 || (ship?.cargo?.spices ?? 0) > 0;
      const councilDistance = carryingCargo && councilDockPoints.length ? Math.min(...councilDockPoints.map((dock) => Math.hypot(middleX - dock.x, middleY - dock.y))) : 0;
      const seekingFish = Boolean(ship && fishTargets.length && epCargoFits(ship.cargo, "fish"));
      const fishDistance = seekingFish ? Math.min(...fishTargets.map((tile) => Math.hypot(middleX - tile.x, middleY - tile.y))) : 0;
      const originEdge = state.board.edges[move.fromEdge];
      const originX = (state.board.vertices[originEdge.a].x + state.board.vertices[originEdge.b].x) / 2;
      const originY = (state.board.vertices[originEdge.a].y + state.board.vertices[originEdge.b].y) / 2;
      const currentDistance = unseen.length ? Math.min(...unseen.map((tile) => Math.hypot(originX - tile.x, originY - tile.y))) : 0;
      const currentTargetDistance = carryingCrew && missionTargets.length ? Math.min(...missionTargets.map((tile) => Math.hypot(originX - tile.x, originY - tile.y))) : 0;
      const currentCouncilDistance = carryingCargo && councilDockPoints.length ? Math.min(...councilDockPoints.map((dock) => Math.hypot(originX - dock.x, originY - dock.y))) : 0;
      const currentFishDistance = seekingFish ? Math.min(...fishTargets.map((tile) => Math.hypot(originX - tile.x, originY - tile.y))) : 0;
      const carryingSettler = carrying.has(move.fromEdge);
      const exploring = unseen.length > 0 && distance < currentDistance;
      const useful = reveals || exploring || (carryingCrew && targetDistance < currentTargetDistance) || (carryingCargo && councilDistance < currentCouncilDistance) || (seekingFish && fishDistance < currentFishDistance);
      return { ...move, reveals, carrying: carryingSettler, carryingCrew, carryingCargo, seekingFish, useful, distance, targetDistance, councilDistance, fishDistance };
    }).filter((move) => move.useful).sort((a, b) => Number(b.carryingCargo) - Number(a.carryingCargo) || (a.carryingCargo ? a.councilDistance - b.councilDistance : 0) || Number(b.carryingCrew) - Number(a.carryingCrew) || Number(b.carrying) - Number(a.carrying) || Number(b.seekingFish) - Number(a.seekingFish) || (a.seekingFish ? a.fishDistance - b.fishDistance : 0) || Number(b.reveals) - Number(a.reveals) || (a.carryingCrew ? a.targetDistance - b.targetDistance : a.distance - b.distance));
    return candidates.length ? { type: "move_ship", playerId, fromEdge: candidates[0].fromEdge, toEdge: candidates[0].toEdge } : { type: "finish_movement", playerId };
  }

  const offerAction = incomingOfferAction(state, player);
  if (offerAction) return { ...offerAction, playerId };

  if (state.phase === "main" && state.currentPlayer === playerId && player.fishReplacementAvailable && player.fishTokens?.length === 7) {
    const fishTokenIndex = player.fishTokens.indexOf(Math.min(...player.fishTokens));
    return { type: "replace_fish_token", playerId, fishTokenIndex };
  }

  if (state.phase === "setup_settlement" && state.currentPlayer === playerId) {
    const pick = chooseSetupSpot(state, playerId);
    return pick ? { type: "setup_settlement", playerId, vertexId: pick.vertexId } : null;
  }
  if (state.phase === "setup_road" && state.currentPlayer === playerId) {
    const setupVertex = state.extensions.includes("explorers_pirates") ? state.setupVerticesByPlayer?.[playerId]?.settlementVertex : state.lastSetupVertex;
    const roads = legalRoads(state, playerId, setupVertex);
    return roads.length ? { type: "setup_road", playerId, edgeId: roads[Math.floor(Math.random() * roads.length)] } : null;
  }
  if (state.phase === "setup_ship" && state.currentPlayer === playerId) {
    const edges = legalExplorerStarterShipEdges(state, playerId);
    return edges.length ? { type: "setup_ship", playerId, edgeId: edges[Math.floor(Math.random() * edges.length)] } : null;
  }
  if (state.phase === "discard" && state.pendingDiscards.some((entry) => entry.playerId === playerId)) {
    let discard = state.pendingDiscards.find((entry) => entry.playerId === playerId).count;
    const types = [...RESOURCES, ...COMMODITIES];
    const cards = Object.fromEntries(types.map((resource) => [resource, 0]));
    const priority = [...types].sort((a, b) => {
      const needA = currentGoal(state, player)?.cost[a] ?? 0;
      const needB = currentGoal(state, player)?.cost[b] ?? 0;
      return (cardCount(player, a) - needA) - (cardCount(player, b) - needB);
    });
    for (const resource of priority) {
      const reserve = currentGoal(state, player)?.cost[resource] ?? 0;
      const count = Math.min(discard, Math.max(0, cardCount(player, resource) - reserve));
      cards[resource] = count; discard -= count;
      if (!discard) break;
    }
    if (discard) for (const resource of priority) { const count = Math.min(discard, cardCount(player, resource) - cards[resource]); cards[resource] += count; discard -= count; if (!discard) break; }
    return { type: "discard", playerId, cards };
  }
  if (state.phase === "progress_choice" && state.pendingDefenseRewards?.[0] === playerId) {
    const track = ["science", "trade", "politics"].find((entry) => state.progressDecks[entry]?.length);
    return track ? { type: "choose_defense_progress", playerId, track } : null;
  }
  if (state.phase === "progress_discard" && (state.currentPlayer === playerId || state.pendingProgressDiscards?.[0] === playerId)) {
    const card = [...player.progressCards].sort((a, b) => Number(a.name === "printing" || a.name === "constitution") - Number(b.name === "printing" || b.name === "constitution"))[0];
    return card ? { type: "discard_progress", playerId, cardName: card.name } : { type: "end_turn", playerId };
  }
  if (state.phase === "move_robber" && state.robberOwner === playerId && state.robberMovement === "knight_pirate") {
    const choices = legalPirateTiles(state);
    return choices.length ? { type: "move_pirate", playerId, tileId: choices[0] } : null;
  }
  if (state.phase === "gold_choice" && state.pendingGoldChoices[0]?.playerId === playerId) {
    const { count } = state.pendingGoldChoices[0];
    const goal = currentGoal(state, player);
    const choices = RESOURCES.filter((resource) => state.bank[resource] > 0).sort((a, b) => {
      const needA = Math.max(0, (goal?.cost[a] ?? 0) - player.resources[a]);
      const needB = Math.max(0, (goal?.cost[b] ?? 0) - player.resources[b]);
      return needB - needA || player.resources[a] - player.resources[b];
    });
    const picks = [];
    for (const resource of choices) for (let i = 0; i < Math.min(state.bank[resource], count - picks.length); i++) picks.push(resource);
    return { type: "choose_gold", playerId, resources: picks };
  }
  if (state.phase === "move_robber" && state.robberOwner === playerId) {
    if (state.extensions.includes("seafarers") && state.robberMovement === "roll" && Math.random() < 0.4 && legalPirateTiles(state).length) return { type: "move_pirate", playerId, tileId: legalPirateTiles(state)[0] };
    const legalTiles = new Set(state.robberMovement === "knight_chase" ? legalRobberChaseTiles(state) : legalRobberTiles(state));
    const options = state.board.tiles.filter((tile) => legalTiles.has(tile.id)).map((tile) => {
      const victims = [...new Set(tile.vertices.map((vertexId) => state.players.find((p) => p.structures.some((building) => building.vertex === vertexId))?.id).filter((id) => id !== undefined && id !== playerId))];
      const leadingVictims = victims.reduce((sum, id) => sum + (state.players[id]?.points >= player.points ? 1 : 0), 0);
      return { tile, score: leadingVictims * 4 + victims.length * 2 - (tile.number ? (6 - Math.abs(7 - tile.number)) * 0.35 : 0) };
    }).sort((a, b) => b.score - a.score);
    return options[0] ? { type: "move_robber", playerId, tileId: options[0].tile.id } : null;
  }
  if (["steal", "steal_pirate"].includes(state.phase) && state.robberOwner === playerId) {
    const victim = state.pendingRobberVictims.map((id) => state.players.find((entry) => entry.id === id)).filter(Boolean)
      .sort((a, b) => cardTotal(b) - cardTotal(a))[0];
    return victim ? { type: "steal_resource", playerId, victimId: victim.id } : null;
  }

  if (state.phase === "caravan_vote" && state.currentPlayer === playerId) {
    const paths = legalCamelPaths(state);
    if (!paths.length) return null;
    const ownVertices = new Set(player.structures.map((building) => building.vertex));
    const ownRoutes = new Set([...player.roads, ...(player.bridges ?? [])]);
    const chosen = paths.map((path) => {
      const edge = state.board.edges[path.edgeId];
      const score = Number(ownVertices.has(edge.a) || ownVertices.has(edge.b)) * 4 + Number(ownRoutes.has(path.edgeId)) * 3;
      return { ...path, score };
    }).sort((a, b) => b.score - a.score)[0];
    const wool = player.resources.sheep > 1 ? 1 : 0;
    const grain = !wool && player.resources.wheat > 1 ? 1 : 0;
    return { type: "submit_caravan_vote", playerId, edgeId: chosen.edgeId, wool, grain };
  }

  if (state.currentPlayer === playerId && (state.phase === "paired_action" || (state.phase === "main" && state.dice !== null))) {
    const robberKnight = legalKnightRobberVertices(state, playerId)[0];
    if (robberKnight !== undefined && legalRobberTiles(state).length) return { type: "chase_robber", playerId, vertexId: robberKnight };
    const pirateKnight = legalKnightPirateVertices(state, playerId)[0];
    if (pirateKnight !== undefined && legalPirateTiles(state).length) return { type: "chase_pirate", playerId, vertexId: pirateKnight };
  }

  if (state.phase === "between_build" && state.currentPlayer === playerId) {
    const buildable = new Set(["build_road", "build_bridge", "build_ship", "build_city", "build_settlement", "build_knight"]);
    const build = availableBuilds(state, player).filter((entry) => buildable.has(entry.type)).sort((a, b) => b.score - a.score)[0];
    return build ? { ...build, playerId } : { type: "pass_between_build", playerId };
  }
  if (state.phase === "paired_action" && state.currentPlayer === playerId) {
    const fishAction = fishermenAction(state, player);
    if (fishAction) return fishAction;
    const build = availableBuilds(state, player).sort((a, b) => b.score - a.score)[0];
    if (build) return { ...build, playerId };
    const goal = currentGoal(state, player);
    if ((state.expansions.traders_barbarians?.scenario === "rivers" || state.extensions.includes("explorers_pirates")) && player.coins >= 2 && player.coinsUsedThisTurn < 2) {
      const shortage = Object.entries(goal?.cost ?? {}).filter(([resource, needed]) => player.resources[resource] < needed && state.bank[resource] > 0)
        .sort((a, b) => (player.resources[a[0]] - a[1]) - (player.resources[b[0]] - b[1]))[0]?.[0];
      if (shortage) return { type: "trade_gold", playerId, resource: shortage };
    }
    const trade = bankTradeForGoal(state, player, goal);
    return trade ? { ...trade, playerId } : { type: "end_turn", playerId };
  }
  if (state.phase === "main" && state.currentPlayer === playerId) {
    if (state.dice === null) return { type: "roll", playerId };
    const epMission = state.expansions.explorers_pirates?.mission;
    const spiceMission = ["spices_for_catan", "explorers_pirates"].includes(epMission);
    const fastGoldFarms = spiceMission ? state.board.tiles.filter((tile) => tile.feature === "spice_farm" && tile.missionAbility === "fast_gold" && tile.spiceCrewOwners?.includes(playerId)).length : 0;
    const fastGoldLimit = fastGoldFarms >= 2 ? 2 : fastGoldFarms ? 1 : 0;
    const fastGoldUsed = player.fastGoldUsedTurn === state.turn ? (player.fastGoldUsedCount ?? 0) : 0;
    if (fastGoldUsed < fastGoldLimit && state.coinBank > 0) {
      const goal = currentGoal(state, player);
      const resource = [...RESOURCES].filter((entry) => player.resources[entry] > 0).sort((a, b) => Number(player.resources[b] > (goal?.cost[b] ?? 0)) - Number(player.resources[a] > (goal?.cost[a] ?? 0)) || player.resources[b] - player.resources[a])[0];
      if (resource) return { type: "ep_fast_gold", playerId, resource };
    }
    const crewsInPlay = player.ships.reduce((sum, ship) => sum + (ship.cargo?.crews ?? 0), 0)
      + player.structures.reduce((sum, building) => sum + (building.kind === "harbor" ? building.cargo?.crews ?? 0 : 0), 0)
      + Object.values(state.expansions.explorers_pirates?.pirateLairs ?? {}).reduce((sum, lair) => sum + lair.crews.filter((crew) => crew.playerId === playerId).length, 0)
      + state.board.tiles.reduce((sum, tile) => sum + Number(tile.spiceCrewOwners?.includes(playerId) ?? false), 0);
    if (["pirate_lairs", "fish_for_catan", "spices_for_catan", "explorers_pirates"].includes(epMission) && crewsInPlay < 3 && (player.crewSupply ?? 0) > 0 && canPay(player, "crew")) {
      const harbor = player.structures.find((building) => building.kind === "harbor" && epCargoFits(building.cargo, "crew"));
      if (harbor) return { type: "load_ep_crew", playerId, vertexId: harbor.vertex };
      const ship = player.ships.find((entry) => epShipTouchesHarbor(state, player, entry) && epCargoFits(entry.cargo, "crew"));
      if (ship) return { type: "load_ep_crew", playerId, edgeId: ship.edge };
    }
    if (player.oldBoot) {
      const visible = (entry) => entry.structures.reduce((sum, building) => sum + (building.kind === "city" ? 2 : 1) + (building.metropolis ? 2 : 0), 0) + (entry.scenarioVP ?? 0) + (state.awardHolders.road === entry.id ? 2 : 0) + (state.awardHolders.army === entry.id ? 2 : 0)
        + (state.expansions.traders_barbarians?.wealthiestId === entry.id ? 1 : 0) - (state.expansions.traders_barbarians?.poorIds?.includes(entry.id) ? 2 : 0);
      const scores = state.players.map(visible); const own = scores[playerId]; const top = Math.max(...scores);
      const target = state.players.find((entry) => entry.id !== playerId && scores[entry.id] >= own);
      if (target && !(own === top && scores.filter((score) => score === top).length === 1)) return { type: "pass_old_boot", targetId: target.id, playerId };
    }
    const fishAction = fishermenAction(state, player);
    if (fishAction) return fishAction;
    if (!state.usedDevelopment && state.round > 0) {
      const knight = player.development.find((card) => card.type === "knight" && card.boughtTurn < state.turn);
      if (knight && state.players.some((other) => other.id !== playerId && cardTotal(other) > 0)) return { type: "play_development", playerId, card: "knight" };
      const plenty = player.development.find((card) => card.type === "year_of_plenty" && card.boughtTurn < state.turn);
      if (plenty && RESOURCES.filter((resource) => state.bank[resource] > 0).length >= 2) {
        const goal = currentGoal(state, player);
        const picks = [...RESOURCES].sort((a, b) => (goal?.cost[b] ?? 0) - player.resources[b] - ((goal?.cost[a] ?? 0) - player.resources[a]));
        const chosen = picks.filter((resource) => state.bank[resource] > 0).slice(0, 2);
        if (chosen.length === 2) return { type: "play_development", playerId, card: "year_of_plenty", resources: chosen };
      }
      const roadCard = player.development.find((card) => card.type === "road_building" && card.boughtTurn < state.turn);
      if (roadCard && !legalVertices(state, playerId).length && roadThatOpensSite(state, player)) return { type: "play_development", playerId, card: "road_building" };
    }
    const builds = availableBuilds(state, player).sort((a, b) => b.score - a.score);
    if (builds.length) return { ...builds[0], playerId };

    const goal = currentGoal(state, player);
    if ((state.expansions.traders_barbarians?.scenario === "rivers" || state.extensions.includes("explorers_pirates")) && player.coins >= 2 && player.coinsUsedThisTurn < 2) {
      const shortage = Object.entries(goal?.cost ?? {}).filter(([resource, needed]) => player.resources[resource] < needed && state.bank[resource] > 0)
        .sort((a, b) => (player.resources[a[0]] - a[1]) - (player.resources[b[0]] - b[1]))[0]?.[0];
      if (shortage) return { type: "trade_gold", playerId, resource: shortage };
    }
    if (player.difficulty !== "easy") {
      const offer = playerTradeForGoal(state, player, goal);
      if (offer) return { ...offer, playerId };
    }
    const bankTrade = bankTradeForGoal(state, player, goal);
    if (bankTrade) return { ...bankTrade, playerId };
    return { type: "end_turn", playerId };
  }
  return null;
}

export function resourceHint(resource) { return RESOURCE_GLYPHS[resource] ?? "·"; }
