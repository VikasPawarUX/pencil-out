import { CURATED, curatedLevel } from '@original/levels/curated';
import { groupOf, endsOf } from '@original/core/moves';
import { solve } from '@original/core/solver';
import { PuzzleState } from '@original/game/puzzleState';

export const fixtures = CURATED.map(({ level }) => {
  const state = new PuzzleState(curatedLevel(level)!);
  const positions = [];
  while (!state.won) {
    const safe = state.safeMoves();
    const { blockers } = solve(state.level.width, state.level.height,
      [...state.arrows.values()], state.rubbers, state.routeHoles);
    let hint = safe[0];
    let bestScore = -1;
    for (const move of safe) {
      const ids = groupOf(state.arrows, state.arrows.get(move.id)!).map(pencil => pencil.id);
      const score = [...blockers.values()].filter(list => list.some(id => ids.includes(id))).length;
      if (score > bestScore) {
        hint = move;
        bestScore = score;
      }
    }
    if (!hint) throw Error('No hint at level ' + level);

    const legal = state.freeMoves();
    const checks = [...state.arrows.values()].flatMap(pencil => endsOf(pencil).map(end => {
      const checked = state.checkMove(pencil.id, end)!;
      return [pencil.id, end, checked.members.map(member => [
        member.id, member.end, member.dir, member.blockerId, member.freeSteps,
        member.distanceToEdge, member.blockerCell ?? null, member.transit ?? null,
      ])];
    }));
    const result = state.tap(hint.id, hint.end);
    if (result.kind !== 'escape') throw Error('Hint failed at level ' + level);
    positions.push({ legal, safe, hint, checks, closed: result.closedHoles });
  }
  return { level, positions };
});

export { STRINGS as strings } from '@original/i18n/strings';
export { LANGUAGES as languages } from '@original/i18n/index';
