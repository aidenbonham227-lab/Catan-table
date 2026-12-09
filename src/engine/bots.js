import { canPay, legalRoads, legalVertices, legalRobberTiles, RESOURCES, RESOURCE_GLYPHS } from "./game.js";

function availableBuilds(state, player) {
  const candidates = [];
  if (canPay(player, "city")) {
    const settlement = player.structures.find((building) => building.kind === "settlement");
    if (settlement) candidates.push({ type: "build_city", vertexId: settlement.vertex, score: 9 });
  }
  if (canPay(player, "settlement")) {
    const spots = legalVertices(state, player.id);
    const best = spots.map((vertexId) => ({ vertexId, score: state.board.vertices[vertexId].tiles.reduce((sum, tileId) => sum + (state.board.tiles[tileId].number ? 6 - Math.abs(7 - state.board.tiles[tileId].number) : 0), 0) })).sort((a, b) => b.score - a.score)[0];
    if (best) candidates.push({ type: "build_settlement", vertexId: best.vertexId, score: 8 + best.score * 0.1 });
  }
  if (canPay(player, "road") || state.freeRoads > 0) {
    const roads = legalRoads(state, player.id);
    if (roads.length) candidates.push({ type: "build_road", edgeId: roads[0], score: state.freeRoads ? 5 : 3 });
  }
  if (canPay(player, "development") && state.devDeck.length) candidates.push({ type: "buy_development", score: player.difficulty === "hard" ? 4 : 2 });
  return candidates;
}

export function chooseBotAction(state, playerId) {
  const player = state.players.find((entry) => entry.id === playerId);
  if (!player?.bot || state.gameOver) return null;
  if (state.phase === "setup_settlement" && state.currentPlayer === playerId) {
    const spots = legalVertices(state, playerId, true);
    const pick = spots.map((vertexId) => ({ vertexId, value: state.board.vertices[vertexId].tiles.reduce((sum, tileId) => sum + (state.board.tiles[tileId].number ? 6 - Math.abs(7 - state.board.tiles[tileId].number) : 0), 0) })).sort((a, b) => b.value - a.value)[Math.floor(Math.random() * Math.min(2, spots.length))];
    return pick ? { type: "setup_settlement", playerId, vertexId: pick.vertexId } : null;
  }
  if (state.phase === "setup_road" && state.currentPlayer === playerId) {
    const roads = legalRoads(state, playerId, state.lastSetupVertex);
    return roads.length ? { type: "setup_road", playerId, edgeId: roads[Math.floor(Math.random() * roads.length)] } : null;
  }
  if (state.phase === "discard" && state.pendingDiscards.some((entry) => entry.playerId === playerId)) {
    let discard = state.pendingDiscards.find((entry) => entry.playerId === playerId).count;
    const cards = Object.fromEntries(RESOURCES.map((resource) => [resource, 0]));
    for (const resource of [...RESOURCES].sort((a, b) => (player.resources[a] || 0) - (player.resources[b] || 0))) {
      const count = Math.min(discard, player.resources[resource]); cards[resource] = count; discard -= count; if (!discard) break;
    }
    return { type: "discard", playerId, cards };
  }
  if (state.phase === "move_robber" && state.robberOwner === playerId) {
    const legalTiles = new Set(legalRobberTiles(state));
    const options = state.board.tiles.filter((tile) => legalTiles.has(tile.id)).map((tile) => {
      const victims = [...new Set(tile.vertices.map((vertexId) => state.players.find((p) => p.structures.some((building) => building.vertex === vertexId))?.id).filter((id) => id !== undefined && id !== playerId))];
      return { tile, victims, score: victims.length * 3 + (tile.number ? 6 - Math.abs(7 - tile.number) : 0) * -0.2 };
    }).sort((a, b) => b.score - a.score);
    return options[0] ? { type: "move_robber", playerId, tileId: options[0].tile.id } : null;
  }
  if (state.phase === "steal" && state.robberOwner === playerId) {
    const victim = state.pendingRobberVictims.map((id) => state.players.find((entry) => entry.id === id)).filter(Boolean).sort((a, b) => Object.values(b.resources).reduce((sum, n) => sum + n, 0) - Object.values(a.resources).reduce((sum, n) => sum + n, 0))[0];
    return victim ? { type: "steal_resource", playerId, victimId: victim.id } : null;
  }
  if (state.phase === "between_build" && state.currentPlayer === playerId) {
    const build = availableBuilds(state, player).filter((entry) => entry.type !== "buy_development").sort((a, b) => b.score - a.score)[0];
    return build ? { ...build, playerId } : { type: "pass_between_build", playerId };
  }
  if (state.phase === "paired_action" && state.currentPlayer === playerId) {
    const build = availableBuilds(state, player).sort((a, b) => b.score - a.score)[0];
    return build ? { ...build, playerId } : { type: "end_turn", playerId };
  }
  if (state.phase === "main" && state.currentPlayer === playerId) {
    if (state.dice === null) return { type: "roll", playerId };
    const easy = player.difficulty === "easy";
    if (!easy && !state.usedDevelopment && state.round > 0) {
      const knight = player.development.find((card) => card.type === "knight" && card.boughtTurn < state.turn);
      if (knight && state.players.some((other) => other.id !== playerId && other.resources.wheat + other.resources.ore >= 2)) return { type: "play_development", playerId, card: "knight" };
    }
    const builds = availableBuilds(state, player).sort((a, b) => b.score - a.score);
    if (builds.length) return { ...builds[0], playerId };
    if (player.difficulty === "hard" && canPay(player, "development") && state.devDeck.length) return { type: "buy_development", playerId };
    return { type: "end_turn", playerId };
  }
  return null;
}

export function resourceHint(resource) { return RESOURCE_GLYPHS[resource] ?? "·"; }
