export const TERRAIN = ["forest", "hills", "pasture", "fields", "mountains", "desert"];
export const TERRAIN_LABELS = { forest: "Forest", hills: "Hills", pasture: "Pasture", fields: "Fields", mountains: "Mountains", desert: "Desert" };
export const RESOURCE_FOR_TERRAIN = { forest: "wood", hills: "brick", pasture: "sheep", fields: "wheat", mountains: "ore" };
export const RESOURCE_LABELS = { wood: "Lumber", brick: "Brick", sheep: "Wool", wheat: "Grain", ore: "Ore" };
const NORMAL_TERRAINS = ["forest", "forest", "forest", "forest", "hills", "hills", "hills", "pasture", "pasture", "pasture", "pasture", "fields", "fields", "fields", "fields", "mountains", "mountains", "mountains", "desert"];
const NUMBERS = [5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11];
const PORTS = ["3:1", "3:1", "3:1", "3:1", "3:1", "wood", "brick", "sheep", "wheat", "ore"];
const SQRT3 = Math.sqrt(3);

export function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function createBoard({ customMap, playerCount = 4 } = {}) {
  const radius = playerCount > 6 ? 3 : 2;
  const coords = [];
  for (let q = -radius; q <= radius; q++) for (let r = Math.max(-radius, -q - radius); r <= Math.min(radius, -q + radius); r++) coords.push({ q, r });
  const terrainSet = radius === 3 ? [...NORMAL_TERRAINS, ...NORMAL_TERRAINS.filter((terrain) => terrain !== "desert")] : NORMAL_TERRAINS;
  const terrains = shuffle(terrainSet);
  const numbers = shuffle(radius === 3 ? [...NUMBERS, ...NUMBERS] : NUMBERS);
  let numberIndex = 0;
  const verticesByKey = new Map();
  const vertices = [];
  const edgesByKey = new Map();
  const edges = [];
  const tiles = coords.map(({ q, r }, index) => {
    const offset = radius === 3 ? 150 : 50;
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
  const portCount = radius === 3 ? 11 : 9;
  const chosenPorts = shuffle(PORTS);
  const ports = [];
  for (let i = 0; i < portCount; i++) {
    const edge = boundary[Math.floor((i * boundary.length) / portCount)];
    const port = chosenPorts[i % chosenPorts.length];
    ports.push({ edge: edge.id, ratio: port === "3:1" ? 3 : 2, resource: port === "3:1" ? null : port });
  }
  const board = { tiles, vertices, edges, ports, radius, robber: tiles.find((tile) => tile.terrain === "desert")?.id ?? 0 };
  if (customMap?.tiles?.length) {
    const customCoords = new Set(customMap.tiles.filter((tile) => Number.isFinite(tile.q) && Number.isFinite(tile.r)).map((tile) => `${tile.q}:${tile.r}`));
    const displacedNumbers = [];
    customMap.tiles.forEach((custom, index) => {
      const target = radius === 3 && Number.isFinite(custom.q) && Number.isFinite(custom.r) ? board.tiles.find((tile) => tile.q === custom.q && tile.r === custom.r) : board.tiles[index];
      if (!target) return;
      customCoords.add(`${target.q}:${target.r}`);
      if (custom.terrain === "desert" && target.number) displacedNumbers.push(target.number);
      if (TERRAIN.includes(custom.terrain)) target.terrain = custom.terrain;
      target.number = target.terrain === "desert" ? null : (custom.number === null ? null : Number(custom.number || target.number));
    });
    if (radius === 3 && customMap.tiles.some((tile) => tile.terrain === "desert")) {
      for (const tile of board.tiles) if (tile.terrain === "desert" && !customCoords.has(`${tile.q}:${tile.r}`)) { tile.terrain = "pasture"; tile.number = displacedNumbers.pop() ?? shuffle(numbers)[0]; }
    }
    if (Array.isArray(customMap.ports)) {
      const outerEdges = board.edges.filter((edge) => edge.tiles.length === 1);
      board.ports = customMap.ports.map((port) => {
        let edge = board.edges[port.edge];
        if (radius === 3 && port.at) edge = outerEdges.find((candidate) => {
          const a = board.vertices[candidate.a]; const b = board.vertices[candidate.b];
          const x = (a.x + b.x) / 2 - 100; const y = (a.y + b.y) / 2 - 100;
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
  return { version: 1, tiles: board.tiles.map(({ q, r, terrain, number }) => ({ q, r, terrain, number })), ports: board.ports.map((port) => { const edge = board.edges[port.edge]; const a = board.vertices[edge.a]; const b = board.vertices[edge.b]; return { edge: port.edge, at: { x: (a.x + b.x) / 2 - 50, y: (a.y + b.y) / 2 - 50 }, ratio: port.ratio, resource: port.resource }; }) };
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
  const notes = [];
  if (missing.length) notes.push(`Missing terrain: ${missing.join(", ")}.`);
  if (redAdjacent > 15) notes.push("Several high-probability numbers touch. Spread the 6s and 8s for a gentler map.");
  if (repeatedTerrainNeighbors > board.tiles.length * 1.25) notes.push("Terrain is clustered. A more even mix may give players better opening choices.");
  if (totalPips < 45 || totalPips > 65) notes.push("The board's total production is unusually low or high.");
  if (!notes.length) notes.push("The terrain mix and number spread look reasonably balanced.");
  return { score: Math.max(0, 100 - missing.length * 22 - Math.max(0, redAdjacent - 15) * 2 - Math.abs(totalPips - 54)), notes, numberCounts: Object.fromEntries(numberCounts), totalPips };
}

export function newEditorBoard() {
  const board = createBoard();
  return mapForSharing(board);
}
