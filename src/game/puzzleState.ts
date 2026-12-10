import { MAX_HEARTS } from '../config';
import { EscapeCheck, Grid, checkEscape } from '../core/grid';
import { Move, MoveCheck, checkMove, endsOf, groupOf, isRubberId, legalMoves, tipCell, tipRay } from '../core/moves';
import { ArrowDef, Cell, End, LevelData, Rubber } from '../core/types';

export type TapResult =
  | { kind: 'escape'; arrows: ArrowDef[]; move: MoveCheck }
  | { kind: 'blocked'; arrows: ArrowDef[]; move: MoveCheck }
  | { kind: 'ignored' };

/**
 * Renderer-independent puzzle state: occupancy, remaining pencils, rubbers
 * and hearts. The game manager drives it; tests drive it directly to prove
 * the gameplay rules and the solver agree. All move rules live in core/moves.
 */
export class PuzzleState {
  readonly grid: Grid;
  readonly arrows = new Map<number, ArrowDef>();
  readonly rubbers: readonly Rubber[];
  hearts = MAX_HEARTS;

  constructor(readonly level: LevelData) {
    this.grid = new Grid(level.width, level.height);
    this.rubbers = level.rubbers ?? [];
    for (const r of this.rubbers) this.grid.placeRubber(r);
    for (const a of level.arrows) {
      this.arrows.set(a.id, a);
      this.grid.place(a);
    }
  }

  get remaining(): number {
    return this.arrows.size;
  }
  /** All pencils gone (rubbers stay on the board). */
  get won(): boolean {
    return this.arrows.size === 0;
  }
  get lost(): boolean {
    return this.hearts <= 0;
  }

  isRubber(id: number): boolean {
    return isRubberId(id);
  }

  /** Head-end check of one pencil on its own (kept for tests and tools). */
  check(id: number): EscapeCheck | null {
    const a = this.arrows.get(id);
    return a ? checkEscape(this.grid, a) : null;
  }

  /** The full move check (both taped pencils, the chosen end). */
  checkMove(id: number, end: End = 0): MoveCheck | null {
    return checkMove(this.grid.width, this.grid.height, this.grid.occ, this.arrows, id, end);
  }

  /**
   * Which end a tap at board position `at` (cell units, may be fractional)
   * moves: the nearer tip of a double-headed pencil, else the head.
   * Without a position: the first clear end, else the head.
   */
  endFor(id: number, at?: { x: number; y: number }): End {
    const a = this.arrows.get(id);
    if (!a?.double) return 0;
    if (!at) return endsOf(a).find((e) => this.checkMove(id, e)?.free) ?? 0;
    const h = tipCell(a, 0);
    const t = tipCell(a, 1);
    return Math.hypot(at.x - t.x, at.y - t.y) < Math.hypot(at.x - h.x, at.y - h.y) ? 1 : 0;
  }

  /** Cells the move sweeps (bodies plus paths up to the edge or the obstruction). */
  sweptCells(id: number, end: End = 0): Cell[] {
    const m = this.checkMove(id, end);
    if (!m) return [];
    const out: Cell[] = [];
    for (const mc of m.members) {
      const a = this.arrows.get(mc.id)!;
      out.push(...a.cells, ...tipRay(this.grid.width, this.grid.height, a, mc.end).slice(0, mc.freeSteps));
    }
    return out;
  }

  /** Taps a pencil (rubbers are ignored). A failed move costs one heart, even for a taped pair. */
  tap(id: number, end: End = 0): TapResult {
    const a = this.arrows.get(id);
    if (!a || this.lost) return { kind: 'ignored' };
    const move = this.checkMove(id, end)!;
    const group = groupOf(this.arrows, a);
    if (move.free) {
      for (const g of group) {
        this.grid.remove(g);
        this.arrows.delete(g.id);
      }
      return { kind: 'escape', arrows: group, move };
    }
    this.hearts = Math.max(0, this.hearts - 1);
    return { kind: 'blocked', arrows: group, move };
  }

  /** Every clear move right now. */
  freeMoves(): Move[] {
    return legalMoves(this.grid.width, this.grid.height, this.grid.occ, this.arrows);
  }

  /** Pencils that can leave right now (both pencils of a clear taped pair). */
  freeArrowIds(): number[] {
    const out = new Set<number>();
    for (const m of this.freeMoves()) for (const g of groupOf(this.arrows, this.arrows.get(m.id)!)) out.add(g.id);
    return [...out].sort((x, y) => x - y);
  }

  restoreHeart(): void {
    this.hearts = Math.min(MAX_HEARTS, this.hearts + 1);
  }
}
