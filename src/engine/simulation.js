import { createGame, reduceGame } from "./game.js?v=20261212k";
import { chooseBotAction } from "./bots.js?v=20261212h";

export async function runBotSimulation({ games = 3, players = 4, difficulty = "normal", target = null, extensions = ["core"], customMap = null, tbScenario = "fishermen", epMission = "land_ho", seafarersScenario = "heading_new_shores", onProgress = () => {} } = {}) {
  const results = { games: [], wins: Array.from({ length: players }, (_, id) => ({ id, name: `Bot ${id + 1}`, wins: 0, points: 0 })), capped: 0, stalled: 0 };
  for (let gameIndex = 0; gameIndex < games; gameIndex++) {
    let state = createGame({ names: Array.from({ length: players }, (_, id) => `Bot ${id + 1}`), botCount: 0, settings: { ...(target ? { target } : {}), botDifficulty: difficulty, setupVariant: "quick", tbScenario, epMission, seafarersScenario }, extensions, customMap, tbScenario });
    state.players.forEach((player) => { player.bot = true; player.difficulty = difficulty; });
    let actions = 0;
    const maxActions = 5000;
    let stoppedBecause = null;
    let playerTrades = 0;
    let playerTradeOffers = 0;
    let playerTradeDeclines = 0;
    let bankTrades = 0;
    const actionsByType = {};
    while (!state.gameOver && actions < maxActions) {
      let playerId;
      const botTradeReply = state.offers.find((offer) => state.players.find((player) => player.id === offer.to)?.bot);
      if (botTradeReply) playerId = botTradeReply.to;
      else if (state.phase === "discard") playerId = state.pendingDiscards.find((entry) => state.players.find((player) => player.id === entry.playerId)?.bot)?.playerId;
      else if (state.phase === "gold_choice") playerId = state.pendingGoldChoices[0]?.playerId;
      else if (state.phase === "progress_choice") playerId = state.pendingDefenseRewards?.[0];
      else if (state.phase === "progress_discard") playerId = state.pendingProgressDiscards?.[0] ?? state.currentPlayer;
      else playerId = ["move_robber", "steal", "steal_pirate"].includes(state.phase) ? state.robberOwner : state.currentPlayer;
      const action = chooseBotAction(state, playerId);
      if (!action) { stoppedBecause = `No bot action for ${state.phase} (player ${playerId ?? "none"}).`; break; }
      try { state = reduceGame(state, action); }
      catch (error) { stoppedBecause = `${action.type} ${JSON.stringify(action)}: ${error.message}`; break; }
      if (action.type === "bank_trade") bankTrades++;
      if (action.type === "offer_trade") playerTradeOffers++;
      if (action.type === "respond_trade") action.accept ? playerTrades++ : playerTradeDeclines++;
      actionsByType[action.type] = (actionsByType[action.type] ?? 0) + 1;
      actions++;
      if (actions % 14 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const winner = state.gameOver ? state.players.find((player) => player.id === state.gameOver.playerId) : null;
    if (winner) results.wins[winner.id].wins++;
    else if (actions >= maxActions) results.capped++;
    else results.stalled++;
    const finalPoints = Math.max(...state.players.map((player) => player.points));
    for (const player of state.players) results.wins[player.id].points += player.points;
    const entry = { winner: winner?.name ?? (actions >= maxActions ? "Action cap" : "Stalled"), points: state.gameOver?.points ?? finalPoints, actions, rounds: state.round, difficulty, playerTradeOffers, playerTrades, playerTradeDeclines, bankTrades, actionsByType, stoppedBecause };
    results.games.push(entry);
    onProgress({ completed: gameIndex + 1, total: games, results: structuredClone(results) });
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return results;
}
