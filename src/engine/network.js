const randomCode = () => `ISLE-${Array.from({ length: 5 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("")}`;

export class PeerRoom {
  constructor() {
    this.peer = null;
    this.isHost = false;
    this.roomCode = "";
    this.connections = new Map();
    this.spectators = new Set();
    this.playerId = null;
    this.handlers = {};
    this.started = false;
  }

  on(event, callback) { this.handlers[event] = callback; return this; }
  emit(event, payload) { this.handlers[event]?.(payload); }

  async createHost({ maxSeats = 4, roomCode = null } = {}) {
    if (!window.Peer) throw new Error("PeerJS did not load. Check your internet connection and reload this page.");
    this.isHost = true;
    const peerId = (roomCode || randomCode()).toLowerCase();
    this.roomCode = peerId.toUpperCase(); this.maxSeats = maxSeats;
    this.peer = new window.Peer(peerId, { debug: 0 });
    await new Promise((resolve, reject) => {
      this.peer.once("open", resolve);
      this.peer.once("error", (error) => reject(new Error(error.type === "unavailable-id" ? "That room code was just taken. Try again." : `Could not open a room: ${error.type}`)));
    });
    this.peer.on("connection", (connection) => this.#acceptHostConnection(connection));
    return this.roomCode;
  }

  async join(code, name, resumePlayerId = null, spectator = false) {
    if (!window.Peer) throw new Error("PeerJS did not load. Check your internet connection and reload this page.");
    this.isHost = false; this.roomCode = code.trim().toUpperCase();
    this.peer = new window.Peer(undefined, { debug: 0 });
    await new Promise((resolve, reject) => {
      this.peer.once("open", resolve);
      this.peer.once("error", (error) => reject(new Error(`Could not join a room: ${error.type}`)));
    });
    const connection = this.peer.connect(this.roomCode.toLowerCase(), { reliable: true, serialization: "json" });
    this.hostConnection = connection;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("No host answered. Check the code and try again.")), 12000);
      connection.once("open", () => { clearTimeout(timer); resolve(); });
      connection.once("error", () => { clearTimeout(timer); reject(new Error("Could not connect to that room.")); });
    });
    connection.on("data", (data) => this.#handleClientMessage(data));
    connection.on("close", () => this.emit("disconnect", "The host connection ended."));
    connection.send({ type: "hello", name, resumePlayerId, spectator });
    return this.roomCode;
  }

  #acceptHostConnection(connection) {
    connection.on("data", (data) => {
      if (data?.type === "hello") {
        if (data.spectator) {
          connection._playerId = null; connection._spectator = true; this.spectators.add(connection);
          connection.send({ type: "seat", playerId: null, spectator: true });
          if (this.latestState) connection.send({ type: "state", state: this.#clientView(this.latestState, null) });
          this.emit("spectator", { name: String(data.name ?? "Spectator").slice(0, 24) });
          return;
        }
        const resumeId = data.resumePlayerId !== null && data.resumePlayerId !== undefined ? Number(data.resumePlayerId) : null;
        const canResume = resumeId !== null && !this.connections.has(resumeId) && this.latestState?.players?.some((player) => player.id === resumeId);
        let playerId = canResume ? resumeId : (this.started ? null : this.#nextGuestSeat());
        if (playerId === null) { connection.send({ type: "error", message: "This room is full." }); connection.close(); return; }
        connection._playerId = playerId;
        connection._name = String(data.name ?? `Player ${playerId + 1}`).slice(0, 24);
        this.connections.set(playerId, connection);
        connection.send({ type: "seat", playerId, resumed: !!canResume });
        this.emit("join", { playerId, name: connection._name, resumed: !!canResume });
        if (this.latestState) connection.send({ type: "state", state: this.#clientView(this.latestState, playerId) });
        this.emit("lobby", this.guestList());
        return;
      }
      if (data?.type === "action") this.emit("action", { ...data.action, playerId: connection._playerId });
    });
    connection.on("close", () => {
      const playerId = connection._playerId;
      if (connection._spectator) { this.spectators.delete(connection); return; }
      if (playerId === undefined) return;
      if (this.connections.get(playerId) === connection) this.connections.delete(playerId);
      this.emit("leave", playerId);
      this.emit("lobby", this.guestList());
    });
  }

  #nextGuestSeat() {
    for (let id = 1; id < (this.maxSeats ?? 8); id++) if (!this.connections.has(id)) return id;
    return null;
  }

  #handleClientMessage(data) {
    if (data?.type === "seat") { this.playerId = data.playerId; this.emit("seat", data); }
    else if (data?.type === "state") this.emit("state", data.state);
    else if (data?.type === "error") this.emit("error", data.message);
  }

  guestList() { return [...this.connections.entries()].map(([playerId, connection]) => ({ playerId, name: connection._name ?? `Player ${playerId + 1}` })); }

  hostBegin(state) { this.started = true; this.broadcastState(state); }
  broadcastState(state) {
    this.latestState = state;
    for (const [playerId, connection] of this.connections) if (connection.open) connection.send({ type: "state", state: this.#clientView(state, playerId) });
    for (const connection of this.spectators) if (connection.open) connection.send({ type: "state", state: this.#clientView(state, null) });
  }

  #clientView(state, playerId) {
    const view = structuredClone(state);
    for (const player of view.players) if (player.id !== playerId) {
      player.resources = Object.fromEntries(["wood", "brick", "sheep", "wheat", "ore"].map((resource) => [resource, 0]));
      player.development = [];
      if (!view.gameOver) player.points = player.structures.reduce((sum, building) => sum + (building.kind === "city" ? 2 : 1), 0) + (view.awardHolders.road === player.id ? 2 : 0) + (view.awardHolders.army === player.id ? 2 : 0);
    }
    const own = view.players.find((player) => player.id === playerId);
    if (view.teams) view.messages = view.messages.filter((message) => message.team === null || message.team === own?.team);
    if (view.extensions.includes("fog") && playerId !== null) {
      const revealed = new Set(view.board.tiles.filter((tile) => tile.terrain === "desert").map((tile) => tile.id));
      for (const structure of own?.structures ?? []) for (const tileId of view.board.vertices[structure.vertex]?.tiles ?? []) revealed.add(tileId);
      view.board.tiles = view.board.tiles.map((tile) => revealed.has(tile.id) ? tile : { ...tile, terrain: "fog", number: null });
    }
    return view;
  }
  sendAction(action) {
    if (this.isHost) this.emit("action", action);
    else if (this.hostConnection?.open) this.hostConnection.send({ type: "action", action });
  }
  setGuestName(playerId, name) { const connection = this.connections.get(playerId); if (connection) connection._name = name; }
  destroy() { this.peer?.destroy(); this.peer = null; this.connections.clear(); this.spectators.clear(); }
}

export function makeInviteUrl(code, name = "Player") {
  const url = new URL(window.location.href);
  url.searchParams.set("room", code.toUpperCase());
  url.searchParams.set("name", name);
  return url.toString();
}
