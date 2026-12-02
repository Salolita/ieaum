import { randomInt } from "node:crypto";
import { applyMove, chooseBotMove, createInitialMatch, getActivePlayer, getLegalMoves, getPawnCoords, rollDice, timeoutRoll } from "../uniludo/rules.js";
import { TEAM_ORDER } from "../uniludo/constants.js";
import { roomIdPattern, turnTimeoutMs, pawnStepMs } from "../uniludo/service.js";
import { limit, PortalError, reply, rpc } from "./portal-store.js";
const synchronizedRoomActions = ["room-view", "room-sync", "room-roll", "room-move"];
const roomActions = ["view", "sync", "join", "leave", "rename", "delete", "start", "reset", "roll", "move"];
const random = () => randomInt(0, 1e6) / 1e6;
function roomCommand(profile, id, action, data = {}) {
  return rpc("portal_uniludo_room", { p_profile: profile, p_room: id, p_action: action, p_data: data });
}
function display(result) {
  if ("error" in result) return reply(result, 409);
  if ("denied" in result) return reply({ error: "\u0628\u0631\u0627\u06CC \u0628\u0627\u0632\u06CC\u060C \u062D\u0633\u0627\u0628 \u0641\u0639\u0627\u0644 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC IEAUM \u0631\u0627 \u0628\u0647 \u0647\u0645\u06CC\u0646 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0645\u062A\u0635\u0644 \u06A9\u0646\u06CC\u062F." }, 403);
  if ("stale" in result) return reply({ error: "\u0646\u0648\u0628\u062A \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u0647 \u0627\u0633\u062A. \u0648\u0636\u0639\u06CC\u062A \u062A\u0627\u0632\u0647\u0654 \u0628\u0627\u0632\u06CC \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F." }, 409);
  return reply("state" in result ? { room: result, serverNow: result.clockMs ?? Date.now() } : result);
}
function title(value) {
  if (typeof value !== "string" || /[\u0000-\u001f\u007f]/.test(value) || !value.trim() || [...value.trim()].length > 60) {
    throw new PortalError(422, "\u0628\u0631\u0627\u06CC \u062C\u0644\u0633\u0647 \u0646\u0627\u0645\u06CC \u0628\u06CC\u0646 \u06F1 \u062A\u0627 \u06F6\u06F0 \u0646\u0648\u06CC\u0633\u0647 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
  }
  return value.trim();
}
function transition(state, revision, pawnId, automatic = false) {
  state = { ...state, pointsByCapacity: true };
  if (state.phase === "awaiting_roll") {
    if (automatic) {
      const activeId = getActivePlayer(state).id;
      state = timeoutRoll(state);
      if (state.players.some((player) => player.id === activeId && player.eliminated)) {
        return { state, animationMs: 0 };
      }
    }
    const roll = rollDice(state, randomInt(1, 7));
    roll.nextState.onlineRoll = { revision: revision + 1, value: roll.diceValue };
    return { state: roll.nextState, dice: roll.diceValue, animationMs: 0 };
  }
  if (state.phase !== "awaiting_move" || state.diceValue === null) return null;
  const active = getActivePlayer(state);
  const move = automatic ? chooseBotMove(state, active.id, state.diceValue) : getLegalMoves(state, active.id, state.diceValue).find((candidate) => candidate.pawnId === pawnId);
  if (!move && automatic) {
    const consecutiveSixes = Math.max(0, state.consecutiveSixes - Number(state.diceValue === 6));
    const roll = rollDice({ ...state, phase: "awaiting_roll", consecutiveSixes }, state.diceValue);
    return { state: roll.nextState, animationMs: 0 };
  }
  if (!move) return null;
  const result = applyMove(state, move, random);
  const from = getPawnCoords(state.pawns.find((pawn) => pawn.id === move.pawnId));
  result.nextState.onlineMove = { revision: revision + 1, pawnId: move.pawnId, path: [from, ...result.pathCoords] };
  return { state: result.nextState, animationMs: result.pathCoords.length * pawnStepMs };
}
async function liveRoom(profile, chat, id, command, input) {
  const isRead = command === "view" || command === "sync";
  const known = command === "sync" && typeof input.revision === "number" && Number.isInteger(input.revision) && input.revision >= 0 && input.revision <= 2147483647 ? input.revision : -1;
  const snapshot = await rpc("portal_uniludo_sync", { p_profile: profile, p_chat: chat, p_room: id, p_known: known });
  if (!("state" in snapshot) || isRead && (snapshot.status !== "playing" || !snapshot.state || !snapshot.team && !snapshot.owner)) return display(snapshot);
  const { state, revision, team } = snapshot;
  const automatic = snapshot.status === "playing" && state?.deadlineAt !== void 0 && state.deadlineAt <= (snapshot.clockMs ?? Date.now());
  if (isRead && !automatic) return display(snapshot);
  if (!isRead && (snapshot.status !== "playing" || !state || !team || getActivePlayer(state).teamId !== team)) {
    throw new PortalError(403, "\u0646\u0648\u0628\u062A \u0634\u0645\u0627 \u0646\u06CC\u0633\u062A.");
  }
  if (!isRead && revision !== input.revision) return display({ stale: true });
  if (!state || !automatic && state.phase !== (command === "roll" ? "awaiting_roll" : "awaiting_move")) {
    throw new PortalError(422, "\u0627\u06CC\u0646 \u062D\u0631\u06A9\u062A \u062F\u0631 \u0646\u0648\u0628\u062A \u0641\u0639\u0644\u06CC \u0645\u0645\u06A9\u0646 \u0646\u06CC\u0633\u062A.");
  }
  const next = transition(state, revision, input.pawnId, automatic);
  if (!next) throw new PortalError(422, "\u0627\u06CC\u0646 \u0645\u0647\u0631\u0647 \u0646\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u062D\u0631\u06A9\u062A \u06A9\u0646\u062F.");
  const saved = await rpc("portal_uniludo_timed_play", {
    p_profile: profile,
    p_room: id,
    p_revision: revision,
    p_state: next.state,
    p_automatic: automatic,
    p_animation_ms: next.animationMs
  });
  if (isRead && "stale" in saved) return reply({ unchanged: true });
  return "state" in saved ? reply({ room: saved, dice: next.dice, serverNow: saved.clockMs ?? Date.now() }) : display(saved);
}
async function onlineGame(profile, action, input, chat) {
  if (action === "room-list") return reply({ rooms: await rpc("portal_uniludo_lobbies", { p_profile: profile }) });
  if (action === "room-create") {
    const name = title(input.title);
    if (input.capacity !== 2 && input.capacity !== 3 && input.capacity !== 4) throw new PortalError(422, "\u062A\u0639\u062F\u0627\u062F \u0628\u0627\u0632\u06CC\u06A9\u0646\u0627\u0646 \u0628\u0627\u06CC\u062F \u06F2 \u062A\u0627 \u06F4 \u0646\u0641\u0631 \u0628\u0627\u0634\u062F.");
    if (input.mode !== "casual" && input.mode !== "ranked") throw new PortalError(422, "\u0646\u0648\u0639 \u0628\u0627\u0632\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    await limit("uniludo:room-create:" + profile, 30);
    return display(await roomCommand(profile, null, "create", { title: name, capacity: input.capacity, mode: input.mode }));
  }
  const command = action.slice("room-".length);
  const id = input.roomId;
  if (!roomActions.includes(command) || typeof id !== "string" || !roomIdPattern.test(id)) throw new PortalError(422, "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062C\u0644\u0633\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  if (chat && synchronizedRoomActions.includes(action)) return liveRoom(profile, chat, id, command, input);
  if (command === "join") {
    if (!TEAM_ORDER.includes(input.team)) throw new PortalError(422, "\u0646\u0642\u0634 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    return display(await roomCommand(profile, id, command, { team: input.team }));
  }
  if (command === "rename") return display(await roomCommand(profile, id, command, { title: title(input.title) }));
  if (command === "leave" || command === "delete") return display(await roomCommand(profile, id, command));
  const snapshot = await roomCommand(profile, id, "view");
  if (!("state" in snapshot)) return display(snapshot);
  const { members, capacity, revision, owner, status } = snapshot;
  if (revision !== input.revision) throw new PortalError(409, "\u0648\u0636\u0639\u06CC\u062A \u0628\u0627\u0632\u06CC \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u0647 \u0627\u0633\u062A. \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F.");
  if (command === "start" || command === "reset") {
    if (!owner) throw new PortalError(403, "\u0627\u06CC\u0646 \u06AF\u0632\u06CC\u0646\u0647 \u062F\u0631 \u0627\u062E\u062A\u06CC\u0627\u0631 \u0645\u062F\u06CC\u0631 \u062C\u0644\u0633\u0647 \u0627\u0633\u062A.");
    if (members.length !== capacity || status !== (command === "start" ? "waiting" : "playing")) {
      throw new PortalError(409, "\u0628\u0627\u0632\u06CC \u062F\u0631 \u0627\u06CC\u0646 \u0645\u0631\u062D\u0644\u0647 \u0622\u0645\u0627\u062F\u0647\u0654 \u0634\u0631\u0648\u0639 \u0646\u06CC\u0633\u062A.");
    }
    const next = createInitialMatch({ playerCount: capacity, ruleMode: "student", humanTeam: members[0].team, vsBots: false });
    next.deadlineAt = Date.now() + turnTimeoutMs;
    next.playForPlaces = true;
    next.players = next.players.map((player, index) => ({ ...player, teamId: members[index].team, name: members[index].name }));
    return display(await roomCommand(profile, id, command, { revision, state: next }));
  }
  throw new PortalError(400, "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062C\u0644\u0633\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
}
export {
  onlineGame,
  synchronizedRoomActions
};
