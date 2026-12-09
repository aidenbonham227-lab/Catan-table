export const TERRAIN = ["forest", "hills", "pasture", "fields", "mountains", "desert"];
export const TERRAIN_LABELS = { forest: "Forest", hills: "Hills", pasture: "Pasture", fields: "Fields", mountains: "Mountains", desert: "Desert" };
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
    return { id: index, q, r, x: center.x, y: center.y, terrain, number: terrain === "desert" ? null : numbers[numberIndex++], vertices: vertexIds, edges: edgeIds };
  });
  for (const tile of tiles) {
    tile.vertices.forEach((id) => vertices[id].tiles.push(tile.id));
    tile.edges.forEach((id) => edges[id].tiles.push(tile.id));
  }
  vertices.forEach((vertex) => {
    vertex.edges = edges.filter((edge) => edge.a === vertex.id || edge.b === vertex.id).map((edge) => edge.id);
  });
  const boundary = edges.filter((edge) => edge.tiles.length === 1);
  const portCount = coords.length === 19 ? 9 : coords.length === 37 ? 11 : Math.max(3, Math.min(boundary.length, Math.round(Math.sqrt(coords.length) * 2)));
  const chosenPorts = shuffle(PORTS);
  const ports = [];
  for (let i = 0; i < portCount; i++) {
    const edge = boundary[Math.floor((i * boundary.length) / portCount)];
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
      target.number = target.terrain === "desert" ? null : (custom.number === null ? null : Number(custom.number || target.number));
    });
    if (Array.isArray(customMap.ports)) {
      const outerEdges = board.edges.filter((edge) => edge.tiles.length === 1);
      board.ports = customMap.ports.map((port) => {
        let edge = board.edges[port.edge];
        if (port.at) edge = outerEdges.find((candidate) => {
          const a = board.vertices[candidate.a]; const b = board.vertices[candidate.b];
          const x = (a.x + b.x) / 2 - board.offset; const y = (a.y + b.y) / 2 - board.offset;
          return Math.abs(x - port.at.x) < 1 && Math.abs(y - port.at.y) < 1;
        });
        return edge ? { edge: edge.id, ratio: Number(port.ratio) === 2 ? 2 : 3, resource: ["wood", "brick", "sheep", "wheat", "ore"].includes(port.resource) ? port.resource : null } : null;
      }).filter(Boolean);
    }
    board.robber = board.tiles.find((tile) => tile.terrain === "desert")?.id ?? 0;
  }
  return board;
}

export function hydrateBoard(saved) {
  return createBoard({ customMap: saved });
}

export function mapForSharing(board) {
  return { version: 2, tiles: board.tiles.map(({ q, r, terrain, number }) => ({ q, r, terrain, number })), ports: board.ports.map((port) => { const edge = board.edges[port.edge]; const a = board.vertices[edge.a]; const b = board.vertices[edge.b]; return { edge: port.edge, at: { x: (a.x + b.x) / 2 - board.offset, y: (a.y + b.y) / 2 - board.offset }, ratio: port.ratio, resource: port.resource }; }) };
}

export function checkMapBalance(board) {
  const numberCounts = new Map();
  let redAdjacent = 0;
  let repeatedTerrainNeighbors = 0;
  for (const tile of board.tiles) {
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
  const totalPips = board.tiles.reduce((sum, tile) => sum + (tile.number ? (6 - Math.abs(7 - tile.number)) : 0), 0);
  const expectedPips = Math.max(1, board.tiles.filter((tile) => tile.terrain !== "desert").length * 3);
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
