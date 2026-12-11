import type { ArrowDef, PencilHole, Rubber } from './types';

/** Ghost pairs are disjoint and use two ordinary pencils with a unique pattern. */
export function ghostLayoutErrors(arrows: readonly ArrowDef[]): string[] {
  const byId = new Map(arrows.map((a) => [a.id, a]));
  const errors: string[] = [];
  const owners = new Set<number>();
  const marks = new Set<number>();
  for (const ghost of arrows) {
    if (ghost.ghostFrom === undefined) continue;
    const owner = byId.get(ghost.ghostFrom);
    const mark = ghost.ghostMark;
    if (!owner || owner === ghost || owner.ghostFrom !== undefined || owner.double || ghost.double ||
        owner.tape !== undefined || ghost.tape !== undefined || owner.color !== ghost.color ||
        mark === undefined || !Number.isInteger(mark) || mark < 1 || mark > 3 || owner.ghostMark !== mark ||
        owners.has(owner.id) || marks.has(mark)) {
      errors.push(`Invalid matching pair for ghost pencil ${ghost.id}`);
      continue;
    }
    owners.add(owner.id);
    marks.add(mark);
  }
  for (const a of arrows) {
    if (a.ghostMark !== undefined && a.ghostFrom === undefined && !owners.has(a.id)) errors.push(`Unpaired pencil ${a.id}`);
  }
  return errors;
}

/** Campaign-only constraints. Experimental boards keep their own progression. */
export function campaignMechanicErrors(board: {
  level: number; arrows: readonly ArrowDef[]; rubbers?: readonly Rubber[]; holes?: readonly PencilHole[];
}, usage: { holeUsed: readonly boolean[]; ghostMatters: readonly boolean[] }): string[] {
  const errors = ghostLayoutErrors(board.arrows);
  const milestones = [
    [3, 'Double-headed pencils', board.arrows.some((a) => a.double)],
    [6, 'Erasers', !!board.rubbers?.length],
    [10, 'Portals', !!board.holes?.length],
    [15, 'Taped pencils', board.arrows.some((a) => a.tape !== undefined)],
    [20, 'Ghost pencils', board.arrows.some((a) => a.ghostFrom !== undefined)],
  ] as const;
  for (const [first, name, present] of milestones) {
    if (present && board.level < first) errors.push(`${name} cannot appear before Level ${first}`);
    if (!present && board.level === first) errors.push(`Level ${first} must introduce ${name.toLowerCase()}`);
  }
  board.arrows.forEach((a, i) => {
    if (a.ghostFrom !== undefined && !usage.ghostMatters[i]) errors.push(`Ghost pencil ${a.id} has no effect on an escape`);
  });
  if (board.level >= 20 && !usage.holeUsed.some(Boolean) && !usage.ghostMatters.some(Boolean)) {
    errors.push('A functional portal or ghost pair is required');
  }
  return errors;
}
