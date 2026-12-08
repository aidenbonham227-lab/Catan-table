import { createGame, reduceGame } from "./game.js";
import { chooseBotAction } from "./bots.js";

export async function runBotSimulation({ games = 3, players = 4, difficulty = "normal", target = 10, onProgress = () => {} } = {}) {
  const results = { games: [], wins: Array.from({ length: players }, (_, id) => ({ id, name: `Bot ${id + 1}`, wins: 0, points: 0 })), capped: 0 };
  for (let gameIndex = 0; gameIndex < games; gameIndex++) {
    let state = createGame({ names: Array.from({ length: players }, (_, id) => `Bot ${id + 1}`), botCount: 0, settings: { target, botDifficulty: difficulty } });
    state.players.forEach((player) => { player.bot = true; player.difficulty = difficulty; });
    let actions = 0;
    const maxActions = 1600;
    while (!state.gameOver && actions < maxActions) {
      let playerId;
      if (state.phase === "discard") playerId = state.pendingDiscards.find((entry) => state.players.find((player) => player.id === entry.playerId)?.bot)?.playerId;
      else playerId = state.phase === "move_robber" ? state.robberOwner : state.currentPlayer;
      const action = chooseBotAction(state, playerId);
      if (!action) break;
      try { state = reduceGame(state, action); }
      catch { break; }
      actions++;
      if (actions % 14 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const winner = state.gameOver ? state.players.find((player) => player.id === state.gameOver.playerId) : null;
    if (winner) results.wins[winner.id].wins++;
    else results.capped++;
    const entry = { winner: winner?.name ?? "Turn cap", points: state.gameOver?.points ?? Math.max(...state.players.map((player) => player.points)), actions, rounds: state.round, difficulty };
    results.games.push(entry);
    onProgress({ completed: gameIndex + 1, total: games, results: structuredClone(results) });
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return results;
}
