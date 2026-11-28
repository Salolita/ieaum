import assert from 'node:assert/strict';
import {SEAT_HOME_COORDS,TRACK_LENGTH} from '../uniludo/constants.ts';
import {applyMove,createInitialMatch,getActivePlayer,getLegalMoves,getPawnCoords,rollDice} from '../uniludo/rules.ts';

const initial=createInitialMatch({playerCount:4,ruleMode:'student',humanTeam:'optimization',vsBots:false});
let state=initial;
for(const expected of [1,2,3,0,1]){
  const roll=rollDice(state,5);
  assert.equal(getActivePlayer(roll.nextState).id,expected);
  assert.equal(roll.autoPassed,true);
  assert.equal(roll.nextState.opening,true);
  state=roll.nextState;
}
const opening=rollDice(state,6);
assert.equal(opening.nextState.opening,false);
assert.equal(getActivePlayer(opening.nextState).id,1);
assert.ok(opening.legalMoves.every(move=>move.isExitDorm));
const out=applyMove(opening.nextState,opening.legalMoves[0],()=>0);
assert.equal(out.pathCoords.length,1);
assert.equal(out.extraTurnGranted,true);

const noTrack={...initial,opening:false};
assert.equal(rollDice(noTrack,4).nextState.activePlayerIndex,1);
const almostWon={...initial,opening:false,pawns:initial.pawns.map(pawn=>pawn.playerId===0
  ? {...pawn,progress:[TRACK_LENGTH-1,TRACK_LENGTH+1,TRACK_LENGTH+2,TRACK_LENGTH+3][pawn.pawnIndex]} : pawn)};
const six=rollDice(almostWon,6);
assert.equal(six.bonusRoll,true);
assert.equal(six.nextState.activePlayerIndex,0);
assert.equal(six.nextState.phase,'awaiting_roll');
const winningRoll=rollDice(six.nextState,1);
assert.equal(winningRoll.legalMoves.length,1);
assert.equal(applyMove(winningRoll.nextState,winningRoll.legalMoves[0]).nextState.winnerId,0);

for (const player of initial.players) {
  for (let progress=-1;progress<TRACK_LENGTH+4;progress++) {
    const pawns=initial.pawns.map(pawn=>pawn.playerId===player.id&&pawn.pawnIndex===0?{...pawn,progress}:pawn);
    for(let dice=1;dice<=6;dice++){
      for(const move of getLegalMoves({...initial,pawns},player.id,dice)){
        const {pathCoords:squares}=applyMove({...initial,pawns,diceValue:dice},move,()=>0);
        assert.ok(squares.every(square=>SEAT_HOME_COORDS.every((lane,seat)=>seat===player.id||
          lane.every(cell=>cell.col!==square.col||cell.row!==square.row))));
        if (move.toProgress >= TRACK_LENGTH) {
          const pawn=pawns.find(item=>item.id===move.pawnId)!;
          assert.deepEqual(getPawnCoords({...pawn,progress:move.toProgress}),SEAT_HOME_COORDS[player.id][move.toProgress-TRACK_LENGTH]);
        }
      }
    }
  }
}
console.log('Menchak opening order, one roll from dorm, six bonus near home and safe pawn paths passed across all seats.');
