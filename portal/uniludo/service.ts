import type { MatchState, MoveOutcome, rollDice } from './rules';
import type { TeamId } from './constants';

export const uniLudoLabel = 'مِنچَک!';
export const uniLudoUrl = 'https://ieaum.ir/uni-ludo/';
export const uniLudoBot = 'https://t.me/ieaumbot?start=uniludo';
export const uniLudoTelegramOnly = 'برای ورود از ربات تلگرام اقدام نمایید.\nاین بازی در قالب مینی‌اپ تلگرام ارائه شده است.';
export const turnTimeoutMs = 10_000;
export const pawnStepMs = 60;

export interface RankedMatch { id: string; revision: number; state: MatchState }
export interface RankingRow { rank: number; name: string; points: number; games: number; wins: number; mine: boolean; manualPoints?: number; manualAdded?:number; manualRemoved?:number }
export type RankingSort = 'points' | 'wins' | 'games';
export type RoomMode = 'casual' | 'ranked';
export interface RoomSummary {
  id: string; title: string; capacity: 2 | 3 | 4; mode: RoomMode;
  status: 'waiting' | 'playing' | 'finished' | 'closed'; count: number; owner: boolean; joined: boolean;
}
export interface RoomMember { team: TeamId; name: string; present?: boolean }
export interface OnlineRoom extends RoomSummary {
  team: TeamId | null; members: RoomMember[]; state: MatchState | null; revision: number; clockMs?: number;
}
export function placementPoints(capacity: RoomSummary['capacity'], place: number, eliminated = false) {
  return eliminated ? 0 : Math.max(0, (capacity - place) * 5);
}
export const roomIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
export type RankedRoll = Omit<ReturnType<typeof rollDice>, 'nextState'>;
export type RankedMove = Omit<MoveOutcome, 'nextState'>;
