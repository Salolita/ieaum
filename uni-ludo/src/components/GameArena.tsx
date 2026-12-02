import type {GridCoord, TeamId} from '../../../portal/uniludo/constants';
import {getActivePlayer, getGraduatedCount, type LegalMove, type MatchState} from '../../../portal/uniludo/rules';
import {DiceWidget} from './DiceWidget';
import {MenchBoard, type PawnFlight} from './MenchBoard';
import {PlayerHudCard} from './PlayerHudCard';
import {TurnClock} from './TurnClock';

export function GameArena({match, dice, rolling, canRoll, interactive, legalMoves, pawnFlight,
  captureFlashCoord = null, prompt, onRoll, onMove, deadline, presence}: {
  match: MatchState; dice: number; rolling: boolean; canRoll: boolean; interactive: boolean; legalMoves: LegalMove[];
  pawnFlight?: PawnFlight; captureFlashCoord?: GridCoord | null; prompt: string; deadline?: number;
  onRoll: () => void; onMove: (move: LegalMove) => void;
  presence?: Partial<Record<TeamId, boolean>>;
}) {
  const activePlayer = getActivePlayer(match);
  // Spatial alignment: Top row [Left=Seat 1, Right=Seat 2], Bottom row [Left=Seat 0, Right=Seat 3]
  const topPlayers = [1, 2]
    .map((seat) => match.players.find((p) => p.id === seat))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));
  const bottomPlayers = [0, 3]
    .map((seat) => match.players.find((p) => p.id === seat))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  function players(seats: typeof topPlayers) {
    return <div dir="ltr" className="game-arena-players">
      {seats.map(player => <div key={player.id} style={{gridColumn: player.id === 1 || player.id === 0 ? 1 : 2}}>
        <PlayerHudCard player={player}
        graduatedCount={getGraduatedCount(match.pawns, player.id)}
        isActive={player.id === activePlayer.id && match.phase !== 'finished'} present={presence?.[player.teamId]} compact />
      </div>)}
    </div>;
  }

  return <section aria-label="صفحهٔ بازی" className="game-arena">
    {players(topPlayers)}
    <div className="game-arena-board">
      <MenchBoard players={match.players} pawns={match.pawns} activePlayerId={activePlayer.id}
        legalMoves={legalMoves} ruleMode={match.config.ruleMode} pawnFlight={pawnFlight}
        captureFlashCoord={captureFlashCoord} onSelectMove={onMove} interactive={interactive} />
    </div>
    {players(bottomPlayers)}
    <div className="game-arena-dice">
      <DiceWidget value={dice} rolling={rolling} canRoll={canRoll} activeFacultyId={activePlayer.teamId}
        activePlayerName={activePlayer.name} isBotTurn={activePlayer.isBot} promptText={prompt} onRoll={onRoll} />
      <div className="turn-clock-slot">
        {deadline !== undefined && <TurnClock deadline={deadline} label={match.phase === 'awaiting_move' ? 'مهلت حرکت مهره' : 'مهلت تاس انداختن'} />}
      </div>
    </div>
  </section>;
}
