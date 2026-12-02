import { randomInt } from 'node:crypto';
import { applyMove, chooseBotMove, createInitialMatch, getActivePlayer, getLegalMoves, getPawnCoords, rollDice, timeoutRoll, type MatchState } from '../uniludo/rules.js';
import { TEAM_ORDER, type TeamId } from '../uniludo/constants.js';
import { roomIdPattern, turnTimeoutMs, pawnStepMs, type OnlineRoom, type RoomSummary } from '../uniludo/service.js';
import { limit, PortalError, reply, rpc } from './portal-store.js';

export const synchronizedRoomActions = ['room-view','room-sync','room-roll','room-move'];
const roomActions = ['view','sync','join','leave','rename','delete','start','reset','roll','move'];
const random = () => randomInt(0, 1_000_000) / 1_000_000;
type RoomResult = OnlineRoom | {ok: true} | {error: string; id?: string; closed?: boolean} | {unchanged: true} | {stale: true} | {denied: true};

function roomCommand(profile: string, id: string | null, action: string, data: object = {}) {
  return rpc<RoomResult>('portal_uniludo_room', {p_profile: profile, p_room: id, p_action: action, p_data: data});
}

function display(result: RoomResult) {
  if ('error' in result) return reply(result, 409);
  if ('denied' in result) return reply({error:'برای بازی، حساب فعال دانشجویی IEAUM را به همین تلگرام متصل کنید.'},403);
  if ('stale' in result) return reply({error:'نوبت تغییر کرده است. وضعیت تازهٔ بازی را بررسی کنید.'},409);
  return reply('state' in result ? {room:result,serverNow:result.clockMs ?? Date.now()} : result);
}

function title(value: unknown) {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value) || !value.trim() || [...value.trim()].length > 60) {
    throw new PortalError(422, 'برای جلسه نامی بین ۱ تا ۶۰ نویسه وارد کنید.');
  }
  return value.trim();
}

function transition(state: MatchState, revision: number, pawnId?: unknown, automatic = false) {
  state = { ...state, pointsByCapacity: true };
  if (state.phase === 'awaiting_roll') {
    if (automatic) {
      const activeId = getActivePlayer(state).id;
      state = timeoutRoll(state);
      if (state.players.some(player => player.id === activeId && player.eliminated)) {
        return {state,animationMs:0};
      }
    }
    const roll = rollDice(state,randomInt(1,7));
    roll.nextState.onlineRoll = {revision:revision + 1,value:roll.diceValue};
    return {state:roll.nextState,dice:roll.diceValue,animationMs:0};
  }
  if (state.phase !== 'awaiting_move' || state.diceValue === null) return null;
  const active = getActivePlayer(state);
  const move = automatic ? chooseBotMove(state,active.id,state.diceValue)
    : getLegalMoves(state,active.id,state.diceValue).find(candidate => candidate.pawnId === pawnId);
  if (!move && automatic) {
    // A saved roll may have lost its last legal move after a rules update. Resolve that die without rolling again.
    const consecutiveSixes = Math.max(0, state.consecutiveSixes - Number(state.diceValue === 6));
    const roll = rollDice({...state, phase:'awaiting_roll', consecutiveSixes}, state.diceValue);
    return {state:roll.nextState,animationMs:0};
  }
  if (!move) return null;
  const result = applyMove(state,move,random);
  const from = getPawnCoords(state.pawns.find(pawn => pawn.id === move.pawnId)!);
  result.nextState.onlineMove = {revision:revision + 1,pawnId:move.pawnId,path:[from,...result.pathCoords]};
  return {state:result.nextState,animationMs:result.pathCoords.length * pawnStepMs};
}

async function liveRoom(profile: string, chat: string, id: string, command: string, input: Record<string, unknown>) {
  const isRead = command === 'view' || command === 'sync';
  const known = command === 'sync' && typeof input.revision === 'number' && Number.isInteger(input.revision)
    && input.revision >= 0 && input.revision <= 2147483647 ? input.revision : -1;
  const snapshot = await rpc<RoomResult>('portal_uniludo_sync',{p_profile:profile,p_chat:chat,p_room:id,p_known:known});
  if (!('state' in snapshot) || (isRead && (snapshot.status !== 'playing' || !snapshot.state || (!snapshot.team && !snapshot.owner)))) return display(snapshot);
  const {state, revision, team} = snapshot;
  const automatic = snapshot.status === 'playing' && state?.deadlineAt !== undefined
    && state.deadlineAt <= (snapshot.clockMs ?? Date.now());
  if (isRead && !automatic) return display(snapshot);
  if (!isRead && (snapshot.status !== 'playing' || !state || !team || getActivePlayer(state).teamId !== team)) {
    throw new PortalError(403, 'نوبت شما نیست.');
  }
  if (!isRead && revision !== input.revision) return display({stale:true});
  if (!state || (!automatic && state.phase !== (command === 'roll' ? 'awaiting_roll' : 'awaiting_move'))) {
    throw new PortalError(422, 'این حرکت در نوبت فعلی ممکن نیست.');
  }
  const next = transition(state,revision,input.pawnId,automatic);
  if (!next) throw new PortalError(422, 'این مهره نمی‌تواند حرکت کند.');
  const saved = await rpc<RoomResult>('portal_uniludo_timed_play',{
    p_profile:profile,p_room:id,p_revision:revision,p_state:next.state,p_automatic:automatic,p_animation_ms:next.animationMs,
  });
  if (isRead && 'stale' in saved) return reply({unchanged:true});
  return 'state' in saved ? reply({room:saved,dice:next.dice,serverNow:saved.clockMs ?? Date.now()}) : display(saved);
}

export async function onlineGame(profile: string, action: string, input: Record<string, unknown>, chat?: string) {
  if (action === 'room-list') return reply({rooms: await rpc<RoomSummary[]>('portal_uniludo_lobbies', {p_profile: profile})});
  if (action === 'room-create') {
    const name = title(input.title);
    if (input.capacity !== 2 && input.capacity !== 3 && input.capacity !== 4) throw new PortalError(422, 'تعداد بازیکنان باید ۲ تا ۴ نفر باشد.');
    if (input.mode !== 'casual' && input.mode !== 'ranked') throw new PortalError(422, 'نوع بازی معتبر نیست.');
    await limit('uniludo:room-create:' + profile, 30);
    return display(await roomCommand(profile, null, 'create', {title: name, capacity: input.capacity, mode: input.mode}));
  }
  const command = action.slice('room-'.length);
  const id = input.roomId;
  if (!roomActions.includes(command) || typeof id !== 'string' || !roomIdPattern.test(id)) throw new PortalError(422, 'درخواست جلسه معتبر نیست.');
  if (chat && synchronizedRoomActions.includes(action)) return liveRoom(profile,chat,id,command,input);
  if (command === 'join') {
    if (!TEAM_ORDER.includes(input.team as TeamId)) throw new PortalError(422, 'نقش معتبر نیست.');
    return display(await roomCommand(profile, id, command, {team: input.team}));
  }
  if (command === 'rename') return display(await roomCommand(profile, id, command, {title: title(input.title)}));
  if (command === 'leave' || command === 'delete') return display(await roomCommand(profile, id, command));

  const snapshot = await roomCommand(profile, id, 'view');
  if (!('state' in snapshot)) return display(snapshot);
  const {members, capacity, revision, owner, status} = snapshot;
  if (revision !== input.revision) throw new PortalError(409, 'وضعیت بازی تغییر کرده است. دوباره تلاش کنید.');
  if (command === 'start' || command === 'reset') {
    if (!owner) throw new PortalError(403, 'این گزینه در اختیار مدیر جلسه است.');
    if (members.length !== capacity || status !== (command === 'start' ? 'waiting' : 'playing')) {
      throw new PortalError(409, 'بازی در این مرحله آمادهٔ شروع نیست.');
    }
    const next = createInitialMatch({playerCount: capacity, ruleMode: 'student', humanTeam: members[0].team, vsBots: false});
    next.deadlineAt = Date.now() + turnTimeoutMs;
    next.playForPlaces = true;
    next.players = next.players.map((player, index) => ({...player, teamId: members[index].team, name: members[index].name}));
    return display(await roomCommand(profile, id, command, {revision, state: next}));
  }

  throw new PortalError(400, 'درخواست جلسه معتبر نیست.');
}
