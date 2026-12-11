export const TERRAIN = ["forest", "hills", "pasture", "fields", "mountains", "desert", "sea", "gold_fields", "swamp", "oasis", "castle", "quarry", "glassworks", "trade_castle", "watering_hole"];
export const TERRAIN_LABELS = { forest: "Forest", hills: "Hills", pasture: "Pasture", fields: "Fields", mountains: "Mountains", desert: "Desert", sea: "Sea", gold_fields: "Gold fields", swamp: "Swamp", oasis: "Oasis", castle: "Castle", quarry: "Quarry", glassworks: "Glassworks", trade_castle: "Castle trade hub", watering_hole: "Watering hole" };
export const RESOURCE_FOR_TERRAIN = { forest: "wood", hills: "brick", pasture: "sheep", fields: "wheat", mountains: "ore" };
export const RESOURCE_LABELS = { wood: "Lumber", brick: "Brick", sheep: "Wool", wheat: "Grain", ore: "Ore" };
const NORMAL_TERRAINS = ["forest", "forest", "forest", "forest", "hills", "hills", "hills", "pasture", "pasture", "pasture", "pasture", "fields", "fields", "fields", "fields", "mountains", "mountains", "mountains", "desert"];
const NUMBERS = [5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11];
const FIVE_SIX_TERRAINS = ["forest", "forest", "forest", "forest", "forest", "forest", "hills", "hills", "hills", "hills", "hills", "pasture", "pasture", "pasture", "pasture", "pasture", "pasture", "fields", "fields", "fields", "fields", "fields", "fields", "mountains", "mountains", "mountains", "mountains", "mountains", "desert", "desert"];
const FIVE_SIX_NUMBERS = [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12];
const PORTS = ["3:1", "3:1", "3:1", "3:1", "3:1", "wood", "brick", "sheep", "wheat", "ore"];
const SQRT3 = Math.sqrt(3);

export function coordsForMap(shape = "hex", size = 2) {
  const radius = Math.max(1, Math.min(5, Number(size) || 2));
  const coords = [];
  for (let q = -radius; q <= radius; q++) for (let r = -radius; r <= radius; r++) {
    const distance = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
    const keep = shape === "square" ? true
      : shape === "diamond" ? Math.abs(q) + Math.abs(r) <= radius + Math.floor(radius / 2)
      : shape === "ring" ? distance <= radius && distance >= Math.max(1, radius - 1)
      : shape === "archipelago" ? distance <= radius && !(Math.abs(q) <= 1 && Math.abs(r) <= 1 && Math.abs(q + r) <= 1)
      : distance <= radius;
    if (keep) coords.push({ q, r });
  }
  if (coords.length < 7) {
    coords.length = 0;
    for (let q = -1; q <= 1; q++) for (let r = -1; r <= 1; r++) if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= 1) coords.push({ q, r });
  }
  return coords;
}

export function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function createBoard({ customMap, playerCount = 4 } = {}) {
  const coordsForRadius = (radius) => {
    const coords = [];
    for (let q = -radius; q <= radius; q++) for (let r = Math.max(-radius, -q - radius); r <= Math.min(radius, -q + radius); r++) coords.push({ q, r });
    return coords;
  };
  const radius = playerCount > 6 ? 3 : 2;
  const standardCoords = coordsForRadius(radius);
  const fiveSixOuter = coordsForRadius(3).filter(({ q, r }) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) === 3);
  const selectedOuter = new Set(Array.from({ length: 11 }, (_, index) => Math.floor(index * fiveSixOuter.length / 11)));
  const fiveSixCoords = [...coordsForRadius(2), ...fiveSixOuter.filter((_, index) => selectedOuter.has(index))];
  const coords = customMap?.tiles?.length && customMap.tiles.every((tile) => Number.isFinite(tile.q) && Number.isFinite(tile.r))
    ? customMap.tiles.map(({ q, r }) => ({ q: Number(q), r: Number(r) }))
    : playerCount === 5 || playerCount === 6 ? fiveSixCoords : standardCoords;
  if (!coords.length) throw new Error("A map needs at least one hex.");
  const boardRadius = Math.max(1, ...coords.map(({ q, r }) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r))));
  const usesFiveSixSet = (playerCount === 5 || playerCount === 6) && coords.length === 30;
  const terrainSet = coords.length === 19 ? NORMAL_TERRAINS : usesFiveSixSet ? FIVE_SIX_TERRAINS : coords.length === 37 ? [...NORMAL_TERRAINS, ...NORMAL_TERRAINS.filter((terrain) => terrain !== "desert")] : Array.from({ length: coords.length }, (_, index) => NORMAL_TERRAINS[index % NORMAL_TERRAINS.length]);
  if (coords.length >= 7 && !terrainSet.includes("desert")) terrainSet[terrainSet.length - 1] = "desert";
  const terrains = shuffle(terrainSet);
  const numberSource = usesFiveSixSet ? FIVE_SIX_NUMBERS : coords.length === 37 ? [...NUMBERS, ...NUMBERS] : NUMBERS;
  const numberCount = terrainSet.filter((terrain) => terrain !== "desert").length;
  const numbers = shuffle(Array.from({ length: numberCount }, (_, index) => numberSource[index % numberSource.length]));
  let numberIndex = 0;
  const verticesByKey = new Map();
  const vertices = [];
  const edgesByKey = new Map();
  const edges = [];
  const tiles = coords.map(({ q, r }, index) => {
    const offset = boardRadius >= 3 ? 150 : 50;
    const center = { x: offset + 1.5 * 34 * q, y: offset + SQRT3 * 34 * (r + q / 2) };
    const vertexIds = [];
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 3) * i;
      const x = center.x + 34 * Math.cos(angle);
      const y = center.y + 34 * Math.sin(angle);
      const key = `${Math.round(x * 100)}:${Math.round(y * 100)}`;
      let id = verticesByKey.get(key);
      if (id === undefined) {
        id = vertices.length;
        verticesByKey.set(key, id);
        vertices.push({ id, x, y, edges: [], tiles: [] });
      }
      vertexIds.push(id);
    }
    const edgeIds = [];
    for (let i = 0; i < 6; i++) {
      const a = vertexIds[i];
      const b = vertexIds[(i + 1) % 6];
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      let id = edgesByKey.get(key);
      if (id === undefined) {
        id = edges.length;
        edgesByKey.set(key, id);
        edges.push({ id, a: Math.min(a, b), b: Math.max(a, b), tiles: [] });
      }
      edgeIds.push(id);
    }
    const terrain = terrains[index];
    return { id: index, q, r, x: center.x, y: center.y, terrain, number: ["desert", "sea", "castle"].includes(terrain) ? null : numbers[numberIndex++], islandId: null, homeIsland: false, vertices: vertexIds, edges: edgeIds };
  });
  for (const tile of tiles) {
    tile.vertices.forEach((id) => vertices[id].tiles.push(tile.id));
    tile.edges.forEach((id) => edges[id].tiles.push(tile.id));
  }
  vertices.forEach((vertex) => {
    vertex.edges = edges.filter((edge) => edge.a === vertex.id || edge.b === vertex.id).map((edge) => edge.id);
  });
  const boundary = edges.filter((edge) => edge.tiles.length === 1);
  const coastalEdges = edges.filter((edge) => {
    const adjacent = edge.tiles.map((tileId) => tiles[tileId].terrain);
    const bordersLand = adjacent.some((terrain) => terrain !== "sea");
    return bordersLand && (edge.tiles.length === 1 || adjacent.includes("sea"));
  });
  const portCount = coords.length === 19 ? 9 : coords.length === 37 ? 11 : Math.max(3, Math.min(coastalEdges.length, Math.round(Math.sqrt(coords.length) * 2)));
  const chosenPorts = shuffle(PORTS);
  const ports = [];
  for (let i = 0; i < Math.min(portCount, coastalEdges.length); i++) {
    const edge = coastalEdges[Math.floor((i * coastalEdges.length) / Math.min(portCount, coastalEdges.length))];
    const port = chosenPorts[i % chosenPorts.length];
    ports.push({ edge: edge.id, ratio: port === "3:1" ? 3 : 2, resource: port === "3:1" ? null : port });
  }
  const board = { tiles, vertices, edges, ports, radius: boardRadius, offset: boardRadius >= 3 ? 150 : 50, robber: tiles.find((tile) => tile.terrain === "desert")?.id ?? 0 };
  if (customMap?.tiles?.length) {
    const customCoords = new Set(customMap.tiles.filter((tile) => Number.isFinite(tile.q) && Number.isFinite(tile.r)).map((tile) => `${tile.q}:${tile.r}`));
    const displacedNumbers = [];
    customMap.tiles.forEach((custom, index) => {
      const target = Number.isFinite(custom.q) && Number.isFinite(custom.r) ? board.tiles.find((tile) => tile.q === custom.q && tile.r === custom.r) : board.tiles[index];
      if (!target) return;
      customCoords.add(`${target.q}:${target.r}`);
      if (custom.terrain === "desert" && target.number) displacedNumbers.push(target.number);
      if (TERRAIN.includes(custom.terrain)) target.terrain = custom.terrain;
      target.islandId = custom.islandId ?? null;
      target.homeIsland = Boolean(custom.homeIsland);
      target.fogHidden = Boolean(custom.fogHidden);
      target.fogTerrain = custom.fogTerrain ?? null;
      target.fogNumber = Number.isInteger(custom.fogNumber) ? custom.fogNumber : null;
      target.feature = custom.feature ?? null;
      target.missionDie = Number.isInteger(custom.missionDie) ? custom.missionDie : null;
      target.missionAbility = custom.missionAbility ?? null;
      target.councilDockIndexes = Array.isArray(custom.councilDockIndexes) ? custom.councilDockIndexes.filter((index) => Number.isInteger(index) && index >= 0 && index < 6) : null;
      target.number = ["desert", "sea", "oasis", "castle"].includes(target.terrain) ? null : (custom.number === null ? null : Number(custom.number || target.number));
    });
    if (Array.isArray(customMap.ports)) {
      const usableCoast = board.edges.filter((edge) => {
        const adjacent = edge.tiles.map((tileId) => board.tiles[tileId].terrain);
        return adjacent.some((terrain) => terrain !== "sea") && (edge.tiles.length === 1 || adjacent.includes("sea"));
      });
      board.ports = customMap.ports.map((port) => {
        let edge = board.edges[port.edge];
        if (port.at) edge = usableCoast.find((candidate) => {
          const a = board.vertices[candidate.a]; const b = board.vertices[candidate.b];
          const x = (a.x + b.x) / 2 - board.offset; const y = (a.y + b.y) / 2 - board.offset;
          return Math.abs(x - port.at.x) < 1 && Math.abs(y - port.at.y) < 1;
        });
        return edge ? { edge: edge.id, ratio: Number(port.ratio) === 2 ? 2 : 3, resource: ["wood", "brick", "sheep", "wheat", "ore"].includes(port.resource) ? port.resource : null } : null;
      }).filter(Boolean);
    }
    board.robber = Number.isInteger(customMap.robber) ? customMap.robber : board.tiles.find((tile) => tile.terrain === "desert")?.id ?? board.tiles.find((tile) => tile.terrain !== "sea")?.id ?? 0;
    board.pirate = Number.isInteger(customMap.pirate) ? customMap.pirate : null;
    if (board.tiles.some((tile) => tile.terrain === "sea") && !customMap.tiles.some((tile) => tile.islandId)) {
      const land = board.tiles.filter((tile) => tile.terrain !== "sea");
      const neighbors = new Map(land.map((tile) => [tile.id, []]));
      for (const edge of board.edges) {
        if (edge.tiles.length !== 2) continue;
        const [first, second] = edge.tiles;
        if (neighbors.has(first) && neighbors.has(second)) { neighbors.get(first).push(second); neighbors.get(second).push(first); }
      }
      const unseen = new Set(land.map((tile) => tile.id));
      const islands = [];
      while (unseen.size) {
        const start = unseen.values().next().value;
        const queue = [start]; const component = [];
        unseen.delete(start);
        while (queue.length) {
          const tileId = queue.shift(); component.push(tileId);
          for (const neighbor of neighbors.get(tileId) ?? []) if (unseen.delete(neighbor)) queue.push(neighbor);
        }
        islands.push(component);
      }
      islands.sort((a, b) => b.length - a.length);
      for (const [index, island] of islands.entries()) for (const tileId of island) {
        board.tiles[tileId].islandId = index === 0 ? "home" : `custom-island-${index}`;
        board.tiles[tileId].homeIsland = index === 0;
      }
    }
    if (!Array.isArray(customMap.ports)) {
      const coast = board.edges.filter((edge) => {
        const adjacent = edge.tiles.map((tileId) => board.tiles[tileId].terrain);
        return adjacent.some((terrain) => terrain !== "sea") && (edge.tiles.length === 1 || adjacent.includes("sea"));
      });
      const landCount = board.tiles.filter((tile) => tile.terrain !== "sea").length;
      const desiredPorts = landCount === 19 ? 9 : landCount === 37 ? 11 : Math.max(3, Math.min(coast.length, Math.round(Math.sqrt(landCount) * 2)));
      const order = shuffle(PORTS);
      board.ports = Array.from({ length: Math.min(desiredPorts, coast.length) }, (_, index) => {
        const edge = coast[Math.floor(index * coast.length / Math.min(desiredPorts, coast.length))];
        const port = order[index % order.length];
        return { edge: edge.id, ratio: port === "3:1" ? 3 : 2, resource: port === "3:1" ? null : port };
      });
    }
  }
  return board;
}

export function createBarbarianAttackMap() {
  const board = createBoard({ playerCount: 4 });
  const outer = board.tiles.filter((tile) => Math.max(Math.abs(tile.q), Math.abs(tile.r), Math.abs(tile.q + tile.r)) === 2)
    .sort((a, b) => Math.atan2(a.y - board.offset, a.x - board.offset) - Math.atan2(b.y - board.offset, b.x - board.offset));
  const inner = board.tiles.filter((tile) => !outer.includes(tile));
  const castle = outer.find((tile) => tile.q === -2 && tile.r === 0) ?? outer[0];
  const desert = outer.find((tile) => tile.q === 2 && tile.r === 0) ?? outer[6];
  const coastTerrain = ["hills", "hills", "forest", "forest", "pasture", "pasture", "pasture", "fields", "fields", "mountains"];
  const innerTerrain = ["hills", "forest", "pasture", "fields", "fields", "mountains", "mountains"];
  const productiveCoast = outer.filter((tile) => tile !== castle && tile !== desert);
  productiveCoast.forEach((tile, index) => { tile.terrain = coastTerrain[index]; tile.number = null; tile.barbarianCount = 0; tile.conquered = false; });
  inner.forEach((tile, index) => { tile.terrain = innerTerrain[index]; tile.number = null; tile.barbarianCount = 0; tile.conquered = false; });
  castle.terrain = "castle"; castle.number = null; castle.barbarianCount = 0; castle.conquered = false;
  desert.terrain = "desert"; desert.number = null; desert.barbarianCount = 0; desert.conquered = false;
  // The first coastal 4 sits beside the castle; the route order below starts there.
  const coastalNumbers = [4, 3, 2, 5, 6, 8, 9, 10, 11, 12];
  productiveCoast.forEach((tile, index) => { tile.number = coastalNumbers[index]; });
  inner.forEach((tile, index) => { tile.number = [3, 4, 5, 6, 8, 9, 10][index]; });
  productiveCoast.find((tile) => tile.number === 2).barbarianCount = 1;
  productiveCoast.find((tile) => tile.number === 12).barbarianCount = 1;
  const directionGroup = (edgeId) => {
    const edge = board.edges[edgeId]; const a = board.vertices[edge.a]; const b = board.vertices[edge.b];
    let degrees = ((Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI) % 180 + 180) % 180;
    return Math.round(degrees / 60) % 3;
  };
  board.castleHexId = castle.id;
  board.castleEdgeGroups = [0, 1, 2].map((group) => castle.edges.filter((edgeId) => directionGroup(edgeId) === group));
  const coastalOrder = [...productiveCoast].sort((a, b) => Math.atan2(a.y - board.offset, a.x - board.offset) - Math.atan2(b.y - board.offset, b.x - board.offset));
  const start = coastalOrder.findIndex((tile) => tile.number === 4);
  board.coastalOrder = [...coastalOrder.slice(start), ...coastalOrder.slice(0, start)].map((tile) => tile.id);
  board.robber = null;
  board.pirate = null;
  board.fishingGrounds = [];
  return board;
}

export function hydrateBoard(saved) {
  return createBoard({ customMap: saved });
}

export function mapForSharing(board) {
  return { version: 2, tiles: board.tiles.map(({ q, r, terrain, number, islandId, homeIsland, feature, missionDie, missionAbility, councilDockIndexes, fogHidden, fogTerrain, fogNumber }) => ({ q, r, terrain, number, ...(islandId ? { islandId } : {}), ...(homeIsland ? { homeIsland } : {}), ...(feature ? { feature } : {}), ...(Number.isInteger(missionDie) ? { missionDie } : {}), ...(missionAbility ? { missionAbility } : {}), ...(councilDockIndexes?.length ? { councilDockIndexes } : {}), ...(fogHidden ? { fogHidden, fogTerrain, fogNumber } : {}) })), ports: board.ports.map((port) => { const edge = board.edges[port.edge]; const a = board.vertices[edge.a]; const b = board.vertices[edge.b]; return { edge: port.edge, at: { x: (a.x + b.x) / 2 - board.offset, y: (a.y + b.y) / 2 - board.offset }, ratio: port.ratio, resource: port.resource }; }), ...(Number.isInteger(board.robber) ? { robber: board.robber } : {}), ...(Number.isInteger(board.pirate) ? { pirate: board.pirate } : {}) };
}

export function checkMapBalance(board) {
  const numberCounts = new Map();
  let redAdjacent = 0;
  let repeatedTerrainNeighbors = 0;
  const landTiles = board.tiles.filter((tile) => tile.terrain !== "sea");
  for (const tile of landTiles) {
    if (tile.number) {
      numberCounts.set(tile.number, (numberCounts.get(tile.number) ?? 0) + 1);
      if (tile.number === 6 || tile.number === 8) redAdjacent += tile.vertices.filter((id) => board.vertices[id].tiles.some((otherId) => {
        const other = board.tiles[otherId];
        return other.id !== tile.id && (other.number === 6 || other.number === 8);
      })).length;
    }
    const same = board.edges.reduce((sum, edge) => sum + (edge.tiles.includes(tile.id) && edge.tiles.some((id) => id !== tile.id && board.tiles[id].terrain === tile.terrain) ? 1 : 0), 0);
    repeatedTerrainNeighbors += same / 2;
  }
  const missing = ["forest", "hills", "pasture", "fields", "mountains"].filter((terrain) => !board.tiles.some((tile) => tile.terrain === terrain));
  const totalPips = landTiles.reduce((sum, tile) => sum + (tile.number ? (6 - Math.abs(7 - tile.number)) : 0), 0);
  const expectedPips = Math.max(1, landTiles.filter((tile) => tile.terrain !== "desert").length * 3);
  const notes = [];
  if (missing.length) notes.push(`Missing terrain: ${missing.join(", ")}.`);
  if (redAdjacent > 15) notes.push("Several high-probability numbers touch. Spread the 6s and 8s for a gentler map.");
  if (repeatedTerrainNeighbors > board.tiles.length * 1.25) notes.push("Terrain is clustered. A more even mix may give players better opening choices.");
  if (totalPips < expectedPips * 0.82 || totalPips > expectedPips * 1.18) notes.push("The board's total production is unusually low or high for its size.");
  if (!notes.length) notes.push("The terrain mix and number spread look reasonably balanced.");
  const productionDeviation = Math.abs(totalPips - expectedPips) / expectedPips;
  return { score: Math.max(0, Math.round(100 - missing.length * 22 - Math.max(0, redAdjacent - 15) * 2 - productionDeviation * 100)), notes, numberCounts: Object.fromEntries(numberCounts), totalPips, expectedPips };
}

export function newEditorBoard({ shape = "hex", size = 2 } = {}) {
  const coords = coordsForMap(shape, size);
  const board = createBoard({ playerCount: coords.length > 37 ? 8 : coords.length > 19 ? 7 : 4, customMap: { tiles: coords } });
  return { ...mapForSharing(board), shape, size };
}

function makeSeafarersMap(tiles, name, { portKinds = ["3:1", "3:1", "3:1", "wood", "brick", "sheep", "wheat", "ore"], portCount = 8 } = {}) {
  const draft = createBoard({ customMap: { tiles } });
  const coast = draft.edges.filter((edge) => {
    const adjacent = edge.tiles.map((tileId) => draft.tiles[tileId].terrain);
    return adjacent.some((terrain) => terrain !== "sea") && (edge.tiles.length === 1 || adjacent.includes("sea"));
  });
  const shuffledPorts = shuffle(portKinds);
  draft.ports = Array.from({ length: Math.min(portCount, coast.length) }, (_, index) => {
    const edge = coast[Math.floor((index * coast.length) / Math.min(portCount, coast.length))];
    const resource = shuffledPorts[index % shuffledPorts.length];
    return { edge: edge.id, ratio: resource === "3:1" ? 3 : 2, resource: resource === "3:1" ? null : resource };
  });
  draft.robber = draft.tiles.find((tile) => tile.terrain === "desert")?.id ?? draft.tiles.find((tile) => tile.number === 12 && tile.terrain !== "sea")?.id ?? null;
  draft.pirate = draft.tiles.find((tile) => tile.terrain === "sea")?.id ?? null;
  return { ...mapForSharing(draft), name, shape: "islands", size: 4 };
}

export function createSeafarersMap({ scenario = "heading_new_shores" } = {}) {
  const all = coordsForMap("hex", 4);
  if (scenario === "new_world") {
    const distance = (a, b = { q: 0, r: 0 }) => Math.max(Math.abs(a.q - b.q), Math.abs(a.r - b.r), Math.abs(a.q + a.r - b.q - b.r));
    const mainIsland = all.filter((coord) => distance(coord) <= 2).map((coord) => ({ ...coord, islandId: "world-main", homeIsland: false }));
    const eastIsland = Array.from({ length: 5 }, (_, index) => ({ q: 4, r: index - 4, islandId: "world-east", homeIsland: false }));
    const westIsland = Array.from({ length: 5 }, (_, index) => ({ q: -4, r: index, islandId: "world-west", homeIsland: false }));
    const northIsland = [{ q: 0, r: -4, islandId: "world-north", homeIsland: false }];
    const landCoords = [...mainIsland, ...eastIsland, ...westIsland, ...northIsland];
    const terrainPool = shuffle(["hills", "hills", "hills", "hills", "hills", "forest", "forest", "forest", "forest", "forest", "pasture", "pasture", "pasture", "pasture", "pasture", "fields", "fields", "fields", "fields", "fields", "mountains", "mountains", "mountains", "mountains", "mountains", "gold_fields", "gold_fields", "desert", "desert", "desert"]);
    const numberPool = [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12];
    let assignedNumbers = shuffle(numberPool);
    for (let attempt = 0; attempt < 500; attempt++) {
      const candidate = shuffle(numberPool);
      const redAdjacent = landCoords.some((coord, index) => [6, 8].includes(candidate[index]) && landCoords.some((other, otherIndex) => otherIndex !== index && distance(coord, other) === 1 && [6, 8].includes(candidate[otherIndex])));
      if (!redAdjacent) { assignedNumbers = candidate; break; }
    }
    const terrains = shuffle(terrainPool);
    let numberIndex = 0;
    const landTiles = landCoords.map((coord, index) => ({ ...coord, terrain: terrains[index], number: terrains[index] === "desert" ? null : assignedNumbers[numberIndex++] }));
    const occupied = new Set(landCoords.map((coord) => coord.q + ":" + coord.r));
    const seaCoords = shuffle(all.filter((coord) => !occupied.has(coord.q + ":" + coord.r))).slice(0, 19);
    const tiles = [...landTiles, ...seaCoords.map((coord) => ({ ...coord, terrain: "sea", number: null, islandId: null, homeIsland: false }))];
    const draft = createBoard({ customMap: { tiles } });
    const coast = draft.edges.filter((edge) => {
      const adjacent = edge.tiles.map((tileId) => draft.tiles[tileId].terrain);
      return adjacent.some((terrain) => terrain !== "sea") && (edge.tiles.length === 1 || adjacent.includes("sea"));
    });
    const kinds = shuffle(["3:1", "3:1", "3:1", "3:1", "wood", "brick", "sheep", "wheat", "ore"]);
    const selectedPorts = [];
    for (const edge of shuffle(coast)) {
      const spaced = selectedPorts.every((port) => {
        const other = draft.edges[port.edge];
        return edge.a !== other.a && edge.a !== other.b && edge.b !== other.a && edge.b !== other.b;
      });
      if (!spaced) continue;
      const kind = kinds[selectedPorts.length];
      selectedPorts.push({ edge: edge.id, ratio: kind === "3:1" ? 3 : 2, resource: kind === "3:1" ? null : kind });
      if (selectedPorts.length === kinds.length) break;
    }
    draft.ports = selectedPorts;
    draft.robber = draft.tiles.find((tile) => tile.terrain === "desert")?.id ?? null;
    draft.pirate = draft.tiles.find((tile) => tile.terrain === "sea")?.id ?? null;
    return { ...mapForSharing(draft), name: "New World · generated", shape: "islands", size: 4 };
  }
  if (scenario === "four_islands") {
    const central = all.filter((coord) => Math.max(Math.abs(coord.q), Math.abs(coord.r), Math.abs(coord.q + coord.r)) <= 1);
    central.push({ q: 0, r: -2 });
    const east = Array.from({ length: 4 }, (_, index) => ({ q: 4, r: index - 4 }));
    const west = Array.from({ length: 4 }, (_, index) => ({ q: -4, r: index }));
    const south = Array.from({ length: 4 }, (_, index) => ({ q: index - 3, r: 4 }));
    const groups = [central, east, west, south];
    const landCoords = groups.flatMap((group, index) => group.map((coord) => ({ ...coord, islandId: `island-${index + 1}`, homeIsland: false })));
    const landTypes = shuffle(["forest", "hills", "pasture", "fields", "mountains"].flatMap((terrain) => Array(4).fill(terrain)));
    const numberPool = [2, 3, 3, 4, 4, 5, 5, 5, 6, 6, 8, 8, 9, 9, 9, 10, 10, 11, 11, 12];
    let assignedNumbers = shuffle(numberPool);
    for (let attempt = 0; attempt < 200; attempt++) {
      const candidate = shuffle(numberPool);
      if (landCoords.every((_, index) => !(["forest", "pasture"].includes(landTypes[index]) && [2, 3, 11, 12].includes(candidate[index])))) { assignedNumbers = candidate; break; }
    }
    landCoords.forEach((coord, index) => { coord.terrain = landTypes[index]; coord.number = assignedNumbers[index]; });
    const occupied = new Set(landCoords.map(({ q, r }) => `${q}:${r}`));
    const sea = all.filter((coord) => !occupied.has(`${coord.q}:${coord.r}`) && Math.max(Math.abs(coord.q), Math.abs(coord.r), Math.abs(coord.q + coord.r)) === 3)
      .sort((a, b) => Math.atan2(a.r + a.q / 2, a.q * 1.5) - Math.atan2(b.r + b.q / 2, b.q * 1.5)).slice(0, 15);
    return makeSeafarersMap([...landCoords, ...sea.map((coord) => ({ ...coord, terrain: "sea", number: null }))], "The Four Islands", { portKinds: ["3:1", "3:1", "3:1", "3:1", "wood", "brick", "sheep", "wheat", "ore"], portCount: 9 });
  }
  if (scenario === "through_desert") {
    const home = all.filter((coord) => Math.max(Math.abs(coord.q), Math.abs(coord.r), Math.abs(coord.q + coord.r)) <= 2);
    const strip = home.filter((coord) => coord.q === 0);
    const main = home.filter((coord) => coord.q !== 0);
    const east = Array.from({ length: 3 }, (_, index) => ({ q: 4, r: index - 4 }));
    const west = Array.from({ length: 3 }, (_, index) => ({ q: -4, r: index + 2 }));
    const landCoords = [
      ...main.map((coord) => ({ ...coord, islandId: "main-island", homeIsland: true })),
      ...strip.map((coord) => ({ ...coord, islandId: "desert-strip", homeIsland: false })),
      ...east.map((coord) => ({ ...coord, islandId: "east-island", homeIsland: false })),
      ...west.map((coord) => ({ ...coord, islandId: "west-island", homeIsland: false })),
    ];
    const resources = shuffle(["forest", "forest", "forest", "forest", "forest", "hills", "hills", "hills", "pasture", "pasture", "pasture", "pasture", "fields", "fields", "fields", "fields", "mountains", "mountains", "mountains", "mountains", "gold_fields", "gold_fields"]);
    let resourceIndex = 0;
    landCoords.forEach((coord) => {
      coord.terrain = coord.islandId === "desert-strip" && [-1, 0, 1].includes(coord.r) ? "desert" : resources[resourceIndex++ % resources.length];
    });
    const numbers = shuffle([2, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 11, 12]);
    let numberIndex = 0;
    const numbered = landCoords.filter((coord) => coord.terrain !== "desert");
    for (const coord of numbered) coord.number = numbers[numberIndex++];
    for (const coord of numbered.filter((tile) => tile.terrain === "gold_fields" && [6, 8].includes(tile.number))) {
      const swap = numbered.find((tile) => tile.terrain !== "gold_fields" && ![6, 8].includes(tile.number));
      if (swap) [coord.number, swap.number] = [swap.number, coord.number];
    }
    const occupied = new Set(landCoords.map(({ q, r }) => `${q}:${r}`));
    const sea = all.filter((coord) => !occupied.has(`${coord.q}:${coord.r}`) && Math.max(Math.abs(coord.q), Math.abs(coord.r), Math.abs(coord.q + coord.r)) === 3)
      .sort((a, b) => Math.atan2(a.r + a.q / 2, a.q * 1.5) - Math.atan2(b.r + b.q / 2, b.q * 1.5)).slice(0, 10);
    return makeSeafarersMap([...landCoords, ...sea.map((coord) => ({ ...coord, terrain: "sea", number: null }))], "Through the Desert");
  }
  if (scenario === "fog_islands") {
    const distance = ({ q, r }) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
    const sorted = [...all].sort((a, b) => distance(a) - distance(b) || Math.atan2(a.r + a.q / 2, a.q * 1.5) - Math.atan2(b.r + b.q / 2, b.q * 1.5));
    const coords = sorted.slice(0, 42);
    const homeCoords = sorted.filter((coord) => distance(coord) <= 2).slice(0, 14);
    const homeKeys = new Set(homeCoords.map(({ q, r }) => `${q}:${r}`));
    const unknownCoords = coords.filter((coord) => !homeKeys.has(`${coord.q}:${coord.r}`)).slice(0, 12);
    const hiddenTypes = shuffle(["sea", "sea", "gold_fields", "gold_fields", "hills", "hills", "forest", "pasture", "fields", "fields", "mountains", "mountains"]);
    const hiddenNumbers = shuffle([3, 3, 4, 5, 6, 8, 9, 10, 11, 12]);
    const hiddenKeys = new Set(unknownCoords.map(({ q, r }) => `${q}:${r}`));
    const visibleLandTypes = shuffle(["forest", "forest", "forest", "forest", "pasture", "pasture", "pasture", "pasture", "hills", "hills", "fields", "fields", "mountains", "mountains"]);
    const visibleNumbers = shuffle([3, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 11, 11, 12]);
    let visibleIndex = 0; let hiddenIndex = 0; let hiddenNumberIndex = 0;
    const tiles = coords.map((coord) => {
      const key = `${coord.q}:${coord.r}`;
      if (homeKeys.has(key)) return { ...coord, islandId: "home", homeIsland: true, terrain: visibleLandTypes[visibleIndex], number: visibleNumbers[visibleIndex++] };
      if (hiddenKeys.has(key)) {
        const fogTerrain = hiddenTypes[hiddenIndex++];
        const fogNumber = fogTerrain === "sea" ? null : hiddenNumbers[hiddenNumberIndex++];
        return { ...coord, terrain: "sea", number: null, fogHidden: true, fogTerrain, fogNumber, islandId: null, homeIsland: false };
      }
      return { ...coord, terrain: "sea", number: null, islandId: null, homeIsland: false };
    });
    return makeSeafarersMap(tiles, "The Fog Islands", { portCount: 8 });
  }
  const distance = ({ q, r }) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
  const home = all.filter((coord) => distance(coord) <= 2);
  const ring = all.filter((coord) => distance(coord) === 3).sort((a, b) => {
    const angleA = Math.atan2(a.r + a.q / 2, a.q * 1.5);
    const angleB = Math.atan2(b.r + b.q / 2, b.q * 1.5);
    return angleA - angleB;
  });
  const remote = all.filter(({ q, r }) => q === 4 && r >= -4 && r <= -2);
  const anchor = ring.reduce((best, coord, index) => {
    const angle = Math.atan2(coord.r + coord.q / 2, coord.q * 1.5);
    const target = Math.atan2(-3 + 4 / 2, 4 * 1.5);
    const delta = Math.abs(Math.atan2(Math.sin(angle - target), Math.cos(angle - target)));
    return delta < best.delta ? { index, delta } : best;
  }, { index: 0, delta: Infinity }).index;
  const sea = Array.from({ length: 13 }, (_, offset) => ring[(anchor + offset) % ring.length]);
  const landCoords = [...home.map((coord) => ({ ...coord, islandId: "home", homeIsland: true })), ...remote.map((coord) => ({ ...coord, islandId: "small-east", homeIsland: false }))];
  const basicTerrain = shuffle(["forest", "forest", "forest", "hills", "hills", "hills", "hills", "pasture", "pasture", "pasture", "pasture", "pasture", "fields", "fields", "fields", "fields", "mountains", "mountains", "mountains", "mountains"]);
  const terrains = [...shuffle(basicTerrain.slice(0, 19)), "gold_fields", "gold_fields", basicTerrain[19]];
  const numberPool = shuffle([2, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 8, 8, 8, 9, 9, 10, 10, 10, 11, 11, 12]);
  let assignedNumbers = numberPool;
  for (let attempt = 0; attempt < 300; attempt++) {
    const candidate = shuffle(numberPool);
    const positions = new Map(landCoords.map((coord, index) => [`${coord.q}:${coord.r}`, candidate[index]]));
    const redAdjacent = landCoords.some((coord) => [6, 8].includes(positions.get(`${coord.q}:${coord.r}`)) && landCoords.some((other) => Math.max(Math.abs(coord.q - other.q), Math.abs(coord.r - other.r), Math.abs(coord.q + coord.r - other.q - other.r)) === 1 && [6, 8].includes(positions.get(`${other.q}:${other.r}`))));
    if (!redAdjacent) { assignedNumbers = candidate; break; }
  }
  const tiles = [
    ...landCoords.map((coord, index) => ({ ...coord, terrain: terrains[index], number: assignedNumbers[index] })),
    ...sea.map((coord) => ({ ...coord, terrain: "sea", number: null, islandId: null, homeIsland: false })),
  ];
  const draft = createBoard({ customMap: { tiles } });
  const coast = draft.edges.filter((edge) => {
    const adjacent = edge.tiles.map((tileId) => draft.tiles[tileId].terrain);
    return adjacent.some((terrain) => terrain !== "sea") && (edge.tiles.length === 1 || adjacent.includes("sea"));
  });
  const portKinds = shuffle(["3:1", "3:1", "3:1", "wood", "brick", "sheep", "wheat", "ore"]);
  const ports = Array.from({ length: 8 }, (_, index) => {
    const edge = coast[Math.floor((index * coast.length) / 8)];
    const resource = portKinds[index] === "3:1" ? null : portKinds[index];
    return { edge: edge.id, ratio: resource ? 2 : 3, resource };
  });
  draft.ports = ports;
  draft.robber = draft.tiles.find((tile) => tile.number === 12)?.id ?? 0;
  draft.pirate = draft.tiles.find((tile) => tile.terrain === "sea")?.id ?? null;
  const map = mapForSharing(draft);
  return { ...map, name: scenario === "new_world" ? "New World · generated" : "Heading for New Shores", shape: "islands", size: 4 };
}

export function createExplorersPiratesMap({ mission = "land_ho", playerCount = 4 } = {}) {
  const coords = coordsForMap("hex", 4);
  const distance = ({ q, r }) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
  const home = coords.filter((coord) => distance(coord) <= 2);
  const east = coords.filter(({ q, r }) => q === 4 && r >= -4 && r <= 0);
  const west = coords.filter(({ q, r }) => q === -4 && r >= 0 && r <= 4);
  const land = [
    ...home.map((coord) => ({ ...coord, islandId: "home", homeIsland: true })),
    ...east.map((coord) => ({ ...coord, islandId: "east", homeIsland: false })),
    ...west.map((coord) => ({ ...coord, islandId: "west", homeIsland: false })),
  ];
  const homeTerrain = shuffle(["forest", "forest", "forest", "forest", "hills", "hills", "hills", "pasture", "pasture", "pasture", "pasture", "fields", "fields", "fields", "fields", "mountains", "mountains", "mountains", "desert"]);
  const remoteTerrain = shuffle(["forest", "forest", "hills", "pasture", "fields", "mountains", "forest", "hills", "pasture", "fields"]);
  const hasLairs = ["pirate_lairs", "fish_for_catan", "spices_for_catan", "explorers_pirates"].includes(mission);
  const hasFish = ["fish_for_catan", "spices_for_catan", "explorers_pirates"].includes(mission);
  const hasSpices = ["spices_for_catan", "explorers_pirates"].includes(mission);
  const remoteFeatures = hasLairs ? ["lair", "lair", "lair", "lair", "lair", "lair"] : [];
  const extraLandCoords = coords.filter((coord) => distance(coord) === 3 && !home.some((tile) => tile.q === coord.q && tile.r === coord.r))
    .sort((a, b) => Math.atan2(a.r + a.q / 2, a.q) - Math.atan2(b.r + b.q / 2, b.q))
    .filter((coord, index) => index % 4 === 0).slice(0, hasSpices ? 6 : 0);
  extraLandCoords.forEach((coord, index) => land.push({ ...coord, islandId: `spices-${index < 3 ? "east" : "west"}`, homeIsland: false }));
  const terrainByIsland = new Map();
  home.forEach((coord, index) => terrainByIsland.set(`${coord.q}:${coord.r}`, homeTerrain[index]));
  [...east, ...west].forEach((coord, index) => terrainByIsland.set(`${coord.q}:${coord.r}`, remoteTerrain[index]));
  extraLandCoords.forEach((coord, index) => terrainByIsland.set(`${coord.q}:${coord.r}`, remoteTerrain[(index + 3) % remoteTerrain.length]));
  const numbers = shuffle([3, 3, 4, 4, 5, 6, 6, 8, 8, 9, 10, 10, 11, 11, 12, 3, 4, 5, 6, 8, 9, 10, 11, 12, 4]);
  let numberIndex = 0;
  const featureTiles = [...east, ...west].slice(0, remoteFeatures.length).map((coord, index) => ({ key: `${coord.q}:${coord.r}`, feature: remoteFeatures[index] }));
  const seaCoords = coords.filter((coord) => !land.some((entry) => entry.q === coord.q && entry.r === coord.r));
  const featureByKey = new Map();
  const councilCoord = hasFish ? seaCoords.filter((coord) => home.some((landCoord) => Math.max(Math.abs(coord.q - landCoord.q), Math.abs(coord.r - landCoord.r), Math.abs((coord.q + coord.r) - (landCoord.q + landCoord.r))) === 1)).sort((a, b) => Math.hypot(a.q, a.r) - Math.hypot(b.q, b.r))[0] : null;
  if (councilCoord) featureByKey.set(`${councilCoord.q}:${councilCoord.r}`, { feature: "council" });
  if (hasFish) {
    const shoals = seaCoords.filter((coord) => distance(coord) >= 3 && (!councilCoord || coord.q !== councilCoord.q || coord.r !== councilCoord.r)).sort((a, b) => Math.atan2(a.r + a.q / 2, a.q) - Math.atan2(b.r + b.q / 2, b.q)).filter((_, index) => index % 2 === 0).slice(0, 6);
    shoals.forEach((coord, index) => featureTiles.push({ key: `${coord.q}:${coord.r}`, feature: "fish_shoal", missionDie: (index % 6) + 1 }));
  }
  for (const { key, ...feature } of featureTiles) featureByKey.set(key, feature);
  const spiceFeatureCoords = extraLandCoords;
  spiceFeatureCoords.forEach((coord, index) => featureByKey.set(`${coord.q}:${coord.r}`, { feature: "spice_farm", missionAbility: ["swift_voyage", "pirate_bonus", "fast_gold"][index % 3], number: 3 + (index % 4) }));
  const tiles = coords.map((coord) => {
    const island = land.find((entry) => entry.q === coord.q && entry.r === coord.r);
    const feature = featureByKey.get(`${coord.q}:${coord.r}`);
    if (!island) return { ...coord, terrain: "sea", number: null, islandId: feature?.feature === "fish_shoal" ? "shoals" : null, homeIsland: false, ...(feature?.feature === "council" ? { councilDockIndexes: [0, 3] } : {}), ...(feature ?? {}) };
    const terrain = feature?.feature === "lair" ? "gold_fields" : terrainByIsland.get(`${coord.q}:${coord.r}`);
    const number = terrain === "desert" ? null : (feature?.number ?? numbers[numberIndex++ % numbers.length]);
    return { ...coord, terrain, number, islandId: island.islandId, homeIsland: island.homeIsland, ...(feature ?? {}) };
  });
  const map = mapForSharing(createBoard({ customMap: { tiles, ports: [] }, playerCount }));
  map.name = mission === "land_ho" ? "Uncharted Isles" : mission === "pirate_lairs" ? "Pirate Lairs · generated" : mission === "fish_for_catan" ? "Fish for Catan · generated" : mission === "spices_for_catan" ? "Spices for Catan · generated" : "Explorers & Pirates · generated";
  map.shape = "islands";
  map.size = 4;
  map.ports = [];
  return map;
}
