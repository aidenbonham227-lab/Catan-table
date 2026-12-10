const WAGON_COUNT = 22;

export function isMerchantTrains(state) {
  return state.extensions.includes("traders_barbarians") && state.expansions.traders_barbarians?.scenario === "merchant_trains";
}

export function initializeMerchantTrains(state) {
  const board = state.board;
  const waterhole = board.tiles.find((tile) => tile.q === 0 && tile.r === 0 && tile.terrain !== "sea")
    ?? board.tiles.filter((tile) => tile.terrain !== "sea").sort((a, b) => Math.hypot(a.q, a.r) - Math.hypot(b.q, b.r))[0];
  if (!waterhole) throw new Error("Merchant Trains needs a land hex for the watering hole.");

  const desert = board.tiles.find((tile) => tile.terrain === "desert" && tile.id !== waterhole.id);
  if (waterhole.terrain !== "desert" && desert) {
    desert.terrain = "forest";
    desert.number = waterhole.number;
  }
  waterhole.terrain = "watering_hole";
  waterhole.number = null;
  board.wateringHoleId = waterhole.id;
  board.robber = null;

  const startingEdges = waterhole.edges.filter((_, index) => index % 2 === 0);
  state.expansions.traders_barbarians.merchantTrains = {
    wagons: [],
    wagonSupply: WAGON_COUNT,
    startingEdges,
    waterholeTileId: waterhole.id,
    pendingVote: null,
  };
  state.players.forEach((player) => { player.builtThisActionPhase = false; });
}

export function legalWagonPlacements(state) {
  const scenario = state.expansions.traders_barbarians?.merchantTrains;
  if (!scenario || scenario.wagonSupply <= 0) return [];
  const occupied = new Set(scenario.wagons.map((wagon) => wagon.edgeId));
  const waterholeVertices = new Set(state.board.tiles[scenario.waterholeTileId]?.vertices ?? []);
  const degree = new Map();
  for (const wagon of scenario.wagons) {
    const edge = state.board.edges[wagon.edgeId];
    if (!edge) continue;
    degree.set(edge.a, (degree.get(edge.a) ?? 0) + 1);
    degree.set(edge.b, (degree.get(edge.b) ?? 0) + 1);
  }
  return state.board.edges.filter((edge) => {
    if (occupied.has(edge.id)) return false;
    const a = degree.get(edge.a) ?? 0;
    const b = degree.get(edge.b) ?? 0;
    // The watering hole is the common origin of three distinct trains. Its
    // degree may therefore reach three; all other intersections stay linear.
    if ((a >= 2 && !waterholeVertices.has(edge.a)) || (b >= 2 && !waterholeVertices.has(edge.b))) return false;
    if (scenario.startingEdges.includes(edge.id)) return true;
    // Do not let a train turn back around the watering-hole hex along one of
    // its other perimeter edges.
    if (waterholeVertices.has(edge.a) && waterholeVertices.has(edge.b)) return false;
    return a === 1 || b === 1;
  }).map((edge) => edge.id);
}

export function wagonBonusPointsAtVertex(state, vertexId) {
  const scenario = state.expansions.traders_barbarians?.merchantTrains;
  if (!scenario) return 0;
  const occupied = new Set(scenario.wagons.map((wagon) => wagon.edgeId));
  const count = state.board.vertices[vertexId]?.edges.filter((edgeId) => occupied.has(edgeId)).length ?? 0;
  return count >= 2 ? 1 : 0;
}

export function wagonOnRoadCount(state, playerId, edgeId) {
  const roadOwner = state.players.find((player) => player.id === playerId && player.roads.includes(edgeId));
  if (!roadOwner) return 0;
  return Number(Boolean(state.expansions.traders_barbarians?.merchantTrains?.wagons.some((wagon) => wagon.edgeId === edgeId)));
}
