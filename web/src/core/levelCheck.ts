import { buildOcc, checkMove, endsOf, ghostLocked, groupOf, memberCheck, passages } from './moves';
import type { ArrowDef, Cell, End, PencilHole, Rubber } from './types';

/**
 * Exact level checker for the curated levels (generator v7).
 *
 * It explores every reachable position of a board under the full rules,
 * including one-use and two-way holes, so it answers questions the greedy
 * solver can't: can this still be won, which clear moves lose, how many ways
 * are there to win, and how much a player has to think along the way.
 *
 * A position is the set of pencils still on the board plus the holes still
 * open. Boards are small (at most about 16 pencils and 4 hole pairs), and
 * only positions reachable by legal moves are visited.
 */

export interface CheckBoard {
  width: number;
  height: number;
  arrows: readonly ArrowDef[];
  rubbers?: readonly Rubber[];
  holes?: readonly PencilHole[];
  oneUseHoles?: boolean;
  twoWayHoles?: boolean;
}

/** One way to tap: a pencil (or taped pair) leading with one end. */
interface Target {
  id: number;
  end: End;
}

export interface MoveInfo extends Target {
  free: boolean;
  /** Reaches a winnable position (only meaningful when free). */
  safe: boolean;
  /** Clear by the plain straight ray from the tapped tip, but not actually clear. */
  looksFree: boolean;
  /** Blocked on the plain straight ray, but a hole carries it out. */
  hiddenKey: boolean;
  /** Hole pair indexes this move drops through. */
  holesUsed: number[];
  /** Hole pair indexes whose ray this move enters (even when blocked at the exit). */
  holesEntered: number[];
  /** Pencil or rubber id that blocks it, -1 when clear. */
  blockerId: number;
  /** First pencil or rubber on the plain straight ray from the tapped tip (holes ignored), -1 when none. */
  plainBlockerId: number;
  /** Went through a hole and hit something on the far side. */
  blockedAtExit: boolean;
  child?: number;
  /** A ghost whose movement would be clear if its match had already escaped. */
  waitingForMatch?: boolean;
}

/**
 * Interactions between mechanics, seen somewhere on a mistake-free way
 * through the level (a curated level's plan names the ones it is about):
 * - DR: a rubber holds up one end of a double-headed pencil.
 * - DD: a double-headed pencil waits for another double-headed pencil.
 * - DX: a clear end of a double-headed pencil would lose the level (one-use holes).
 * - HR: a pencil aimed at a rubber escapes through a hole in front of it.
 * - HD: a double-headed pencil leaves through a hole.
 * - HE: a pencil reaches a hole but the far side is blocked.
 * - HX: a clear move would lose the level (it uses a hole another pencil needs).
 * - HT: a taped pair blocks a portal route, is bypassed by one, or waits for a portal traveller.
 * - TD: a taped pair and a double-headed pencil hold each other up.
 * - TT: one taped pair waits for another.
 * - TP: one pencil of a pair is clear, its partner is not.
 * - XL: blocked pencils that look clear are common (on average 0.6 or more per position).
 * Ghost pencils (locked, but solid, until their matching pencil escapes):
 * - GD: a ghost's way out is clear, but its match is still stuck behind others.
 * - GB: a locked ghost stands in another pencil's way.
 * - GG: a match waits for another, still locked, ghost (ghosts chained).
 * - GH: a ghost leaves through a hole.
 * - GX: a clear move would lose the level by using up a hole a ghost needs.
 * - GT: a ghost pair and a taped pair hold each other up.
 * - DG: a ghost pair and a double-headed pencil hold each other up.
 */
export type Interaction = 'DR' | 'DD' | 'DX' | 'HR' | 'HD' | 'HE' | 'HX' | 'HT' | 'TD' | 'TT' | 'TP' | 'XL'
  | 'GD' | 'GB' | 'GG' | 'GH' | 'GX' | 'GT' | 'DG';
export const INTERACTIONS: readonly Interaction[] = ['DR', 'DD', 'DX', 'HR', 'HD', 'HE', 'HX', 'HT', 'TD', 'TT', 'TP', 'XL',
  'GD', 'GB', 'GG', 'GH', 'GX', 'GT', 'DG'];

export interface Position {
  key: number;
  pencils: number;
  win: boolean;
  moves: MoveInfo[];
}

export interface LevelReport {
  solvable: boolean;
  /** Explored too many positions to be sure (never shipped). */
  overBudget: boolean;
  /** Positions visited, and winnable positions reachable without a mistake. */
  positions: number;
  region: number;
  /** Successful moves needed to clear the board (a taped pair is one move). */
  moves: number;
  startTargets: number;
  startFree: number;
  startSafe: number;
  /** Clear moves at the start that lose the level. */
  startTraps: number;
  startLooksFree: number;
  /** Winnable positions (on the way, not the empty board) holding at least one losing clear move. */
  trapPositions: number;
  /** Share of those positions among all on the way. */
  trapShare: number;
  /** Average safe moves per position on the way (lower: harder to find). */
  avgSafe: number;
  /** Average share of tap targets that work and keep the level winnable. */
  avgSafeShare: number;
  /** Average blocked targets that look clear, per position. */
  avgLooksFree: number;
  /** Positions with exactly one safe move, as a share. */
  forcedShare: number;
  /** Expected "thinking" over a random mistake-free playthrough (see positionCost). */
  thinking: number;
  /** Distinct winning move orders (capped). */
  solutions: number;
  /** Per element: does it matter? */
  usage: {
    holeUsed: boolean[];
    holeEntered: boolean[];
    rubberBlocks: boolean[];
    /** Double-headed pencils whose two ends ever differ (one way out works, the other doesn't). */
    doubleChoice: boolean[];
    /** Taped pairs where the partner ever holds up a clear pencil, or the pair crosses a hole. */
    tapeMatters: boolean[];
    /**
     * Ghost pencils that matter: somewhere on a mistake-free way, the ghost's
     * path is clear while its match is still stuck (GD), or the locked ghost
     * holds another pencil up (GB). A ghost whose match is free from the
     * start and that blocks nothing is decoration.
     */
    ghostMatters: boolean[];
  };
  interactions: Interaction[];
}

const MAX_POSITIONS = 400_000;
const SOLUTION_CAP = 1e9;

/**
 * Thinking cost of one position: how hard it is to find a move that works
 * and keeps the level winnable among everything tappable. Losing clear moves
 * and blocked pencils that look clear count extra; a pencil saved only by a
 * hole (looks blocked, isn't) also takes a closer look.
 */
export function positionCost(p: Position): number {
  const targets = p.moves.length;
  let safe = 0;
  let traps = 0;
  let looks = 0;
  let hidden = 0;
  for (const m of p.moves) {
    if (m.free && m.safe) safe++;
    if (m.free && !m.safe) traps++;
    if (m.looksFree) looks++;
    if (m.hiddenKey && m.safe) hidden++;
  }
  if (!safe) return 0;
  const confusers = targets - safe + 0.6 * looks + 1.6 * traps + 0.8 * hidden;
  return Math.log2(1 + confusers / safe);
}

export function explore(b: CheckBoard): { positions: Map<number, Position>; start: number; overBudget: boolean } {
  const arrows = b.arrows;
  const n = arrows.length;
  const holes = b.holes ?? [];
  const rubbers = b.rubbers ?? [];
  const index = new Map(arrows.map((a, i) => [a.id, i]));
  const fullPencils = n >= 31 ? 2 ** n - 1 : (1 << n) - 1;
  const fullHoles = (1 << holes.length) - 1;
  const SHIFT = 2 ** n;
  const keyOf = (pencils: number, open: number) => pencils + open * SHIFT;
  const at = (c: Cell, d: Cell) => c.x === d.x && c.y === d.y;
  const positions = new Map<number, Position>();
  let overBudget = false;

  const visit = (pencils: number, open: number): Position => {
    const key = keyOf(pencils, open);
    const known = positions.get(key);
    if (known) return known;
    const pos: Position = { key, pencils, win: pencils === 0, moves: [] };
    positions.set(key, pos);
    if (pencils === 0) return pos;
    if (positions.size > MAX_POSITIONS) {
      overBudget = true;
      return pos;
    }
    const live = new Map<number, ArrowDef>();
    arrows.forEach((a, i) => {
      if (Math.floor(pencils / 2 ** i) % 2 === 1) live.set(a.id, a);
    });
    const openHoles = holes.filter((_, i) => (open >> i) & 1);
    const route = passages(openHoles, !!b.twoWayHoles);
    const occ = buildOcc(b.width, b.height, live.values(), rubbers);
    const listed = new Set<number>();
    const targets: Target[] = [];
    for (const a of live.values()) {
      if (a.tape !== undefined && listed.has(a.tape)) continue;
      listed.add(a.id);
      for (const end of endsOf(a)) targets.push({ id: a.id, end });
    }
    for (const t of targets) {
      const mc = checkMove(b.width, b.height, occ, live, t.id, t.end, route)!;
      const holeIdx = (m: (typeof mc.members)[number]) =>
        m.transit ? holes.findIndex((h) => at(h.entrance, m.transit!.entrance) || at(h.exit, m.transit!.entrance)) : -1;
      const entered = mc.members.map(holeIdx).filter((i) => i >= 0);
      const used = mc.free ? entered : [];
      // The plain look: each tip's straight ray, holes ignored.
      const plainFree = mc.members.some((m) => {
        const a = live.get(m.id)!;
        return memberCheck(b.width, b.height, occ, a, m.end).free;
      });
      const plainAllFree = mc.members.every((m) => memberCheck(b.width, b.height, occ, live.get(m.id)!, m.end).free);
      const blocker = mc.members.find((m) => !m.free);
      const plain = memberCheck(b.width, b.height, occ, live.get(t.id)!, t.end);
      const pencil = live.get(t.id)!;
      const info: MoveInfo = {
        id: t.id, end: t.end, free: mc.free, safe: false,
        looksFree: !mc.free && plainFree,
        hiddenKey: mc.free && !plainAllFree,
        holesUsed: used, holesEntered: entered,
        blockerId: blocker ? blocker.blockerId : -1,
        plainBlockerId: plain.blockerId,
        blockedAtExit: mc.members.some((m) => !!m.transit?.blockedAtExit),
        waitingForMatch: ghostLocked(pencil, live) && memberCheck(b.width, b.height, occ, pencil, t.end, route).free,
      };
      if (mc.free) {
        let rest = pencils;
        for (const g of groupOf(live, live.get(t.id)!)) rest -= 2 ** index.get(g.id)!;
        let nextOpen = open;
        if (b.oneUseHoles) for (const i of used) nextOpen &= ~(1 << i);
        info.child = keyOf(rest, nextOpen);
      }
      pos.moves.push(info);
    }
    for (const m of pos.moves) {
      if (m.child === undefined) continue;
      const rest = m.child % SHIFT;
      const nextOpen = Math.floor(m.child / SHIFT);
      const c = visit(rest, nextOpen);
      m.safe = c.win;
      if (c.win) pos.win = true;
    }
    return pos;
  };

  visit(fullPencils, fullHoles);
  return { positions, start: keyOf(fullPencils, fullHoles), overBudget };
}

export function checkLevel(b: CheckBoard): LevelReport {
  const { positions, start, overBudget } = explore(b);
  const holes = b.holes ?? [];
  const rubbers = b.rubbers ?? [];
  const s = positions.get(start)!;
  const usage = {
    holeUsed: holes.map(() => false),
    holeEntered: holes.map(() => false),
    rubberBlocks: rubbers.map(() => false),
    doubleChoice: b.arrows.map(() => false),
    tapeMatters: b.arrows.map(() => false),
    ghostMatters: b.arrows.map(() => false),
  };
  const report: LevelReport = {
    solvable: s.win && !overBudget, overBudget, positions: positions.size, region: 0,
    moves: b.arrows.length - b.arrows.filter((a) => a.tape !== undefined).length / 2,
    startTargets: s.moves.length,
    startFree: s.moves.filter((m) => m.free).length,
    startSafe: s.moves.filter((m) => m.free && m.safe).length,
    startTraps: s.moves.filter((m) => m.free && !m.safe).length,
    startLooksFree: s.moves.filter((m) => m.looksFree).length,
    trapPositions: 0, trapShare: 0, avgSafe: 0, avgSafeShare: 0, avgLooksFree: 0, forcedShare: 0,
    thinking: 0, solutions: 0, usage, interactions: [],
  };
  if (!report.solvable) return report;

  // The region: winnable positions reachable without a mistake.
  const region: Position[] = [];
  const seen = new Set<number>([start]);
  const queue = [s];
  while (queue.length) {
    const p = queue.shift()!;
    if (p.pencils === 0) continue;
    region.push(p);
    for (const m of p.moves) {
      if (!m.free || !m.safe || m.child === undefined || seen.has(m.child)) continue;
      seen.add(m.child);
      queue.push(positions.get(m.child)!);
    }
  }
  report.region = region.length;

  const pencilIndex = new Map(b.arrows.map((a, i) => [a.id, i]));
  const rubberIndex = new Map(rubbers.map((r, i) => [r.id, i]));
  let trapPositions = 0;
  let safeSum = 0;
  let shareSum = 0;
  let looksSum = 0;
  let forced = 0;
  for (const p of region) {
    const safe = p.moves.filter((m) => m.free && m.safe);
    if (p.moves.some((m) => m.free && !m.safe)) trapPositions++;
    if (safe.length === 1) forced++;
    safeSum += safe.length;
    shareSum += safe.length / p.moves.length;
    looksSum += p.moves.filter((m) => m.looksFree).length;
    for (const m of p.moves) {
      for (const i of m.holesEntered) usage.holeEntered[i] = true;
      if (m.free && m.safe) for (const i of m.holesUsed) usage.holeUsed[i] = true;
      // A rubber matters when it holds a pencil up, or is the reason a pencil needs a hole.
      for (const id of [m.blockerId, m.plainBlockerId]) {
        const r = rubberIndex.get(id);
        if (r !== undefined) usage.rubberBlocks[r] = true;
      }
    }
    // Double-headed pencils: the two ends lead to different outcomes.
    const byPencil = new Map<number, MoveInfo[]>();
    for (const m of p.moves) byPencil.set(m.id, [...(byPencil.get(m.id) ?? []), m]);
    for (const [id, ms] of byPencil) {
      if (ms.length === 2 && (ms[0].free && ms[0].safe) !== (ms[1].free && ms[1].safe)) usage.doubleChoice[pencilIndex.get(id)!] = true;
    }
  }
  // Interactions between mechanics, over the mistake-free region.
  const byId = new Map(b.arrows.map((a) => [a.id, a]));
  const isRubber = (id: number) => rubberIndex.has(id);
  const seenI = new Set<Interaction>();
  const portalTravellers = new Set(region.flatMap((p) => p.moves
    .filter((m) => m.safe && m.holesUsed.length)
    .map((m) => m.id)));
  const taped = (id: number) => byId.get(id)?.tape !== undefined;
  // Ghost pairs: matches (id of a pencil some ghost waits for), and holes ghosts escape through.
  const matchOf = new Set(b.arrows.flatMap((a) => (a.ghostFrom === undefined ? [] : [a.ghostFrom])));
  const present = (p: Position, id: number) => Math.floor(p.pencils / 2 ** pencilIndex.get(id)!) % 2 === 1;
  const ghostHoles = new Set(region.flatMap((p) => p.moves
    .filter((m) => m.free && m.safe && byId.get(m.id)?.ghostFrom !== undefined)
    .flatMap((m) => m.holesUsed)));
  for (const p of region) {
    if (p.moves.some((m) => m.free && !m.safe)) seenI.add('HX');
    for (const m of p.moves) {
      const a = byId.get(m.id)!;
      const blocker = byId.get(m.blockerId);
      // Ghosts: present(id) is whether that pencil is still on the board here.
      const lockedGhost = blocker?.ghostFrom !== undefined && present(p, blocker.ghostFrom);
      if (m.waitingForMatch && !p.moves.some((o) => o.id === a.ghostFrom && o.free)) {
        usage.ghostMatters[pencilIndex.get(a.id)!] = true;
        seenI.add('GD');
      }
      if (lockedGhost) {
        usage.ghostMatters[pencilIndex.get(blocker!.id)!] = true;
        seenI.add('GB');
        if (matchOf.has(a.id)) seenI.add('GG');
        if (a.tape !== undefined) seenI.add('GT');
        if (a.double) seenI.add('DG');
      }
      const inGhostPair = a.ghostFrom !== undefined || matchOf.has(a.id);
      if (inGhostPair && blocker && blocker.tape !== undefined) seenI.add('GT');
      if (inGhostPair && blocker?.double) seenI.add('DG');
      if (m.free && m.safe && a.ghostFrom !== undefined && m.holesUsed.length) seenI.add('GH');
      if (m.free && !m.safe && a.ghostFrom === undefined && m.holesUsed.some((h) => ghostHoles.has(h))) seenI.add('GX');
      const ok = m.free && m.safe;
      if (a.double) {
        if (isRubber(m.blockerId) || isRubber(m.plainBlockerId)) seenI.add('DR');
        if (blocker?.double) seenI.add('DD');
        if (m.free && !m.safe) seenI.add('DX');
        if (ok && m.holesUsed.length) seenI.add('HD');
        if (blocker && blocker.tape !== undefined) seenI.add('TD');
      }
      if (ok && m.hiddenKey && isRubber(m.plainBlockerId)) seenI.add('HR');
      if (m.blockedAtExit) seenI.add('HE');
      if ((m.holesEntered.length && taped(m.blockerId)) ||
          (ok && m.holesUsed.length && m.hiddenKey && taped(m.plainBlockerId)) ||
          (a.tape !== undefined && portalTravellers.has(m.blockerId))) seenI.add('HT');
      if (a.tape !== undefined) {
        if (blocker?.double) seenI.add('TD');
        if (blocker && blocker.tape !== undefined && blocker.id !== a.tape) seenI.add('TT');
        if (m.looksFree) seenI.add('TP');
      }
    }
  }
  if (looksSum / region.length >= 0.6) seenI.add('XL');
  report.interactions = INTERACTIONS.filter((i) => seenI.has(i));

  // A pair matters when one lane is free but the partner holds it back.
  for (const p of region) {
    for (const m of p.moves) {
      if (m.looksFree && taped(m.id)) usage.tapeMatters[pencilIndex.get(m.id)!] = true;
    }
  }
  for (const a of b.arrows) {
    if (a.tape !== undefined && usage.tapeMatters[pencilIndex.get(a.id)!]) usage.tapeMatters[pencilIndex.get(a.tape)!] = true;
  }

  report.trapPositions = trapPositions;
  report.trapShare = trapPositions / region.length;
  report.avgSafe = safeSum / region.length;
  report.avgSafeShare = shareSum / region.length;
  report.avgLooksFree = looksSum / region.length;
  report.forcedShare = forced / region.length;

  // Expected thinking and solution count, bottom-up over the region.
  const think = new Map<number, number>();
  const count = new Map<number, number>();
  const value = (p: Position): [number, number] => {
    if (p.pencils === 0) return [0, 1];
    const t = think.get(p.key);
    if (t !== undefined) return [t, count.get(p.key)!];
    const safe = p.moves.filter((m) => m.free && m.safe);
    let sum = 0;
    let ways = 0;
    for (const m of safe) {
      const [ct, cw] = value(positions.get(m.child!)!);
      sum += ct;
      ways = Math.min(SOLUTION_CAP, ways + cw);
    }
    const v = positionCost(p) + sum / safe.length;
    think.set(p.key, v);
    count.set(p.key, ways);
    return [v, ways];
  };
  const [thinking, solutions] = value(s);
  report.thinking = thinking;
  report.solutions = solutions;
  return report;
}
