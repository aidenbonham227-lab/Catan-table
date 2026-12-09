import { canPay, COSTS, legalRoads, legalVertices, legalRobberTiles, RESOURCES, RESOURCE_GLYPHS } from "./game.js";

function cardTotal(player) { return RESOURCES.reduce((sum, resource) => sum + (player.resources[resource] ?? 0), 0); }

function openSettlementSites(state) {
  return state.board.vertices.filter((vertex) => !state.players.some((p) => p.structures.some((building) => building.vertex === vertex.id))
    && !vertex.edges.some((edgeId) => {
      const edge = state.board.edges[edgeId];
      const other = edge.a === vertex.id ? edge.b : edge.a;
      return state.players.some((p) => p.structures.some((building) => building.vertex === other));
    }));
}

function roadThatOpensSite(state, player) {
  const sites = new Set(openSettlementSites(state).map((vertex) => vertex.id));
  const starts = new Set(player.structures.map((building) => building.vertex));
  for (const edgeId of player.roads) {
    const edge = state.board.edges[edgeId];
    starts.add(edge.a); starts.add(edge.b);
  }
  for (const vertexId of [...starts]) {
    if (state.players.some((entry) => entry.id !== player.id && entry.structures.some((building) => building.vertex === vertexId))) starts.delete(vertexId);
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
      const other = edge.a === current.vertexId ? edge.b : edge.a;
      const owner = state.players.find((entry) => entry.roads.includes(edgeId));
      if (owner && owner.id !== player.id) continue;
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
    if (!edge || ![edge.a, edge.b].some((vertexId) => player.structures.some((building) => building.vertex === vertexId))) continue;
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

function playerTradeForGoal(state, player, goal) {
  if (!goal || state.offers.some((offer) => offer.from === player.id)) return null;
  const get = Object.entries(goal.cost).filter(([resource, count]) => player.resources[resource] < count)
    .sort((a, b) => (player.resources[a[0]] - a[1]) - (player.resources[b[0]] - b[1]))[0]?.[0];
  if (!get) return null;
  const targets = state.players.filter((entry) => entry.id !== player.id && entry.resources[get] > 0)
    .map((entry) => ({ player: entry, goal: currentGoal(state, entry) }))
    .filter(({ player: target, goal: targetGoal }) => target.resources[get] > (targetGoal?.cost[get] ?? 0));
  for (const { player: target, goal: targetGoal } of targets) {
    const give = RESOURCES.find((resource) => resource !== get
      && player.resources[resource] > (goal.cost[resource] ?? 0)
      && targetGoal && (target.resources[resource] < (targetGoal.cost[resource] ?? 0) || target.resources[resource] < 2));
    if (give) return { type: "offer_trade", targetId: target.id, give, giveCount: 1, get, getCount: 1 };
  }
  return null;
}

function acceptsTrade(state, player, offer) {
  if (offer.giveCount < 1 || offer.getCount < 1 || player.resources[offer.get] < offer.getCount) return false;
  const goal = currentGoal(state, player);
  if (!goal) return false;
  const needBefore = Math.max(0, (goal.cost[offer.give] ?? 0) - player.resources[offer.give]);
  const needAfter = Math.max(0, (goal.cost[offer.give] ?? 0) - (player.resources[offer.give] + offer.giveCount));
  if (player.resources[offer.get] - offer.getCount < (goal.cost[offer.get] ?? 0)) return false;
  return needAfter < needBefore || player.resources[offer.give] < 2;
}

function availableBuilds(state, player) {
  const candidates = [];
  if (player.pieces.cities < 4 && canPay(player, "city")) {
    const settlement = player.structures.find((building) => building.kind === "settlement");
    if (settlement) candidates.push({ type: "build_city", vertexId: settlement.vertex, score: 11 });
  }
  if (player.pieces.settlements < 5 && canPay(player, "settlement")) {
    const spots = legalVertices(state, player.id);
    const ranked = spots.map((vertexId) => ({ vertexId, score: state.board.vertices[vertexId].tiles.reduce((sum, tileId) => sum + (state.board.tiles[tileId].number ? 6 - Math.abs(7 - state.board.tiles[tileId].number) : 0), 0) })).sort((a, b) => b.score - a.score);
    const best = player.difficulty === "easy" ? ranked[Math.floor(Math.random() * Math.min(3, ranked.length))] : ranked[0];
    if (best) candidates.push({ type: "build_settlement", vertexId: best.vertexId, score: 13 + best.score * 0.08 });
  }
  const legalSpots = legalVertices(state, player.id);
  const road = roadThatOpensSite(state, player);
  if ((!legalSpots.length || player.pieces.settlements >= 5) && road && (canPay(player, "road") || state.freeRoads > 0)) {
    candidates.push({ type: "build_road", edgeId: road.edgeId, score: 6 + road.score * 0.05 });
  }
  if (canPay(player, "development") && state.devDeck.length) candidates.push({ type: "buy_development", score: player.difficulty === "hard" ? 7 : 4 });
  return candidates;
}

function incomingOfferAction(state, player) {
  const offer = state.offers.find((entry) => entry.to === player.id);
  if (!offer) return null;
  return { type: "respond_trade", offerId: offer.id, accept: acceptsTrade(state, player, offer) };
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

  const offerAction = incomingOfferAction(state, player);
  if (offerAction) return { ...offerAction, playerId };

  if (state.phase === "setup_settlement" && state.currentPlayer === playerId) {
    const pick = chooseSetupSpot(state, playerId);
    return pick ? { type: "setup_settlement", playerId, vertexId: pick.vertexId } : null;
  }
  if (state.phase === "setup_road" && state.currentPlayer === playerId) {
    const roads = legalRoads(state, playerId, state.lastSetupVertex);
    return roads.length ? { type: "setup_road", playerId, edgeId: roads[Math.floor(Math.random() * roads.length)] } : null;
  }
  if (state.phase === "discard" && state.pendingDiscards.some((entry) => entry.playerId === playerId)) {
    let discard = state.pendingDiscards.find((entry) => entry.playerId === playerId).count;
    const cards = Object.fromEntries(RESOURCES.map((resource) => [resource, 0]));
    const priority = [...RESOURCES].sort((a, b) => {
      const needA = currentGoal(state, player)?.cost[a] ?? 0;
      const needB = currentGoal(state, player)?.cost[b] ?? 0;
      return (player.resources[a] - needA) - (player.resources[b] - needB);
    });
    for (const resource of priority) {
      const reserve = currentGoal(state, player)?.cost[resource] ?? 0;
      const count = Math.min(discard, Math.max(0, player.resources[resource] - reserve));
      cards[resource] = count; discard -= count;
      if (!discard) break;
    }
    if (discard) for (const resource of priority) { const count = Math.min(discard, player.resources[resource] - cards[resource]); cards[resource] += count; discard -= count; if (!discard) break; }
    return { type: "discard", playerId, cards };
  }
  if (state.phase === "move_robber" && state.robberOwner === playerId) {
    const legalTiles = new Set(legalRobberTiles(state));
    const options = state.board.tiles.filter((tile) => legalTiles.has(tile.id)).map((tile) => {
      const victims = [...new Set(tile.vertices.map((vertexId) => state.players.find((p) => p.structures.some((building) => building.vertex === vertexId))?.id).filter((id) => id !== undefined && id !== playerId))];
      const leadingVictims = victims.reduce((sum, id) => sum + (state.players[id]?.points >= player.points ? 1 : 0), 0);
      return { tile, score: leadingVictims * 4 + victims.length * 2 - (tile.number ? (6 - Math.abs(7 - tile.number)) * 0.35 : 0) };
    }).sort((a, b) => b.score - a.score);
    return options[0] ? { type: "move_robber", playerId, tileId: options[0].tile.id } : null;
  }
  if (state.phase === "steal" && state.robberOwner === playerId) {
    const victim = state.pendingRobberVictims.map((id) => state.players.find((entry) => entry.id === id)).filter(Boolean)
      .sort((a, b) => cardTotal(b) - cardTotal(a))[0];
    return victim ? { type: "steal_resource", playerId, victimId: victim.id } : null;
  }

  if (state.phase === "between_build" && state.currentPlayer === playerId) {
    const build = availableBuilds(state, player).filter((entry) => entry.type !== "buy_development").sort((a, b) => b.score - a.score)[0];
    return build ? { ...build, playerId } : { type: "pass_between_build", playerId };
  }
  if (state.phase === "paired_action" && state.currentPlayer === playerId) {
    const build = availableBuilds(state, player).sort((a, b) => b.score - a.score)[0];
    if (build) return { ...build, playerId };
    const trade = bankTradeForGoal(state, player, currentGoal(state, player));
    return trade ? { ...trade, playerId } : { type: "end_turn", playerId };
  }
  if (state.phase === "main" && state.currentPlayer === playerId) {
    if (state.dice === null) return { type: "roll", playerId };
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
