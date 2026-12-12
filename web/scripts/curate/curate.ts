/**
 * Builds the curated levels 1-100 (generator v7) from scripts/curate/plan.ts.
 *
 *   npx vite-node scripts/curate/curate.ts [from] [to]
 *
 * For each generated row it grows many candidate boards to the recipe, one
 * pencil at a time (each step keeps the best of several proposals that leaves
 * the board winnable), checks every finished board exactly with
 * core/levelCheck, drops any that fail a quality gate, and keeps the one
 * closest to the row's thinking target, with ties going to the more
 * interesting board. Hand-made rows are copied from their boards.
 *
 * Output: scripts/curate/out/NNN.json, one file per level (so ranges can be
 * rebuilt on their own), merged into src/levels/curatedLevels.json.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PALETTE } from '../../src/config';
import { checkLevel, type CheckBoard, type Interaction, type LevelReport } from '../../src/core/levelCheck';
import { arrowGeometryErrors } from '../../src/core/grid';
import { campaignMechanicErrors } from '../../src/core/ghostLayout';
import { tapedPortalConflicts } from '../../src/core/boardLayout';
import { doubleFits } from '../../src/core/mechanics';
import { RUBBER_ID_BASE, tapeAnchor } from '../../src/core/moves';
import { Rng, hashString } from '../../src/core/rng';
import { MECHANIC_TUTORIALS, TUTORIAL_LEVELS } from '../../src/core/tutorialLevels';
import { DX, DY, type ArrowDef, type Cell, type Dir, type PencilHole, type Rubber } from '../../src/core/types';
import { EARLY_ORDER_CAP, PLAN, TIGHT_LEVELS, type Shape, type Slot } from './plan';
import { blockerGraph } from '../../src/core/analysis';
import { HOLE_TUTORIAL } from '../../src/levels/holeTutorial';
import { RUBBER_TUTORIAL } from '../../src/levels/rubberTutorial';
import { TAPE_TUTORIAL } from '../../src/levels/tapeTutorial';
import { LEVEL_EDITS } from './edits';

const here = dirname(fileURLToPath(import.meta.url));
/** Per-level files (so a range can be rebuilt on its own), merged into the shipped data. */
const OUT = join(here, 'out');
const SHIPPED = join(here, '../../src/levels/curatedLevels.json');

export interface CuratedLevel {
  level: number;
  idea: string;
  width: number;
  height: number;
  boardMask?: string[];
  arrows: ArrowDef[];
  rubbers: Rubber[];
  holes: PencilHole[];
  hand?: string;
  breather: boolean;
  showcase: boolean;
  /** Search seed of the chosen candidate (for the record). */
  seed: number;
  candidates: number;
}

/* ------------------------------------------------------------ board shapes */

export function makeMask(shape: Shape, w: number, h: number): string[] | undefined {
  const cut = (f: (x: number, y: number) => boolean) =>
    Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => (f(x, y) ? '.' : '#')).join(''));
  const cw = Math.max(1, Math.floor(w * 0.4));
  const ch = Math.max(1, Math.floor(h * 0.4));
  const c = w >= 7 && h >= 7 ? 2 : 1;
  switch (shape) {
    case 'rect': return undefined;
    case 'L': return cut((x, y) => x >= w - cw && y < ch);
    case 'T': return cut((x, y) => y >= h - Math.floor(h / 2) + (h >= 7 ? 0 : 1) && (x < Math.floor(w / 3) || x >= w - Math.floor(w / 3)));
    case 'U': {
      const gap = Math.max(1, w - 4);
      const left = Math.floor((w - gap) / 2);
      return cut((x, y) => y < Math.floor(h / 2) && x >= left && x < left + gap);
    }
    case 'plus': return cut((x, y) => (x < c || x >= w - c) && (y < c || y >= h - c));
    case 'stairs': return cut((x, y) => x - y > w - 3);
    case 'notch': return cut((x, y) => (x < 2 && y === 0) || (x === w - 1 && y >= h - 2));
    case 'H': {
      const mid = w % 2 ? [Math.floor(w / 2)] : [w / 2 - 1, w / 2];
      return cut((x, y) => mid.includes(x) && (y < 2 || y >= h - 2));
    }
    case 'diamond': return cut((x, y) => Math.min(x, w - 1 - x) + Math.min(y, h - 1 - y) < 2);
  }
}

/* -------------------------------------------------------- candidate growth */

interface Grow {
  slot: Slot;
  rng: Rng;
  mask?: string[];
  occ: Int16Array; // -1 empty paper, -2 cut away, -3 hole, pencil id, rubber id
  arrows: ArrowDef[];
  rubbers: Rubber[];
  holes: PencilHole[];
}

const EMPTY = -1;
const CUT = -2;
const HOLE = -3;

function board(g: Grow): CheckBoard {
  return { width: g.slot.w, height: g.slot.h, arrows: g.arrows, rubbers: g.rubbers, holes: g.holes, oneUseHoles: true, twoWayHoles: true };
}

function emptyCells(g: Grow, avoidEdge = false): Cell[] {
  const { w, h } = g.slot;
  const out: Cell[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (g.occ[y * w + x] !== EMPTY) continue;
    if (avoidEdge && (x === 0 || y === 0 || x === w - 1 || y === h - 1)) continue;
    out.push({ x, y });
  }
  return out;
}

function placeFixtures(g: Grow): boolean {
  const { w, h } = g.slot;
  const near = (c: Cell, d: Cell) => Math.abs(c.x - d.x) <= 1 && Math.abs(c.y - d.y) <= 1;
  for (let i = 0; i < g.slot.rubbers; i++) {
    const cells = emptyCells(g);
    if (!cells.length) return false;
    const c = g.rng.pick(cells);
    // Mostly single rubbers; now and then a long one.
    const long = g.rng.next() < 0.25;
    const horiz = g.rng.next() < 0.5;
    const c2 = horiz ? { x: c.x + 1, y: c.y } : { x: c.x, y: c.y + 1 };
    const fits2 = long && c2.x < w && c2.y < h && g.occ[c2.y * w + c2.x] === EMPTY;
    const r: Rubber = { id: RUBBER_ID_BASE + i, x: c.x, y: c.y, w: fits2 && horiz ? 2 : 1, h: fits2 && !horiz ? 2 : 1 };
    g.rubbers.push(r);
    g.occ[c.y * w + c.x] = r.id;
    if (fits2) g.occ[c2.y * w + c2.x] = r.id;
  }
  const holeCells: Cell[] = [];
  for (let i = 0; i < g.slot.holes; i++) {
    const pick = () => {
      const cells = emptyCells(g, true).filter((c) => !holeCells.some((d) => near(c, d)));
      return cells.length ? g.rng.pick(cells) : null;
    };
    const a = pick();
    if (!a) return false;
    holeCells.push(a);
    g.occ[a.y * w + a.x] = HOLE;
    // The partner sits on another row and column (else one ray would see both).
    const cells = emptyCells(g, true).filter((c) => !holeCells.some((d) => near(c, d)) && c.x !== a.x && c.y !== a.y);
    if (!cells.length) return false;
    const b = g.rng.pick(cells);
    holeCells.push(b);
    g.occ[b.y * w + b.x] = HOLE;
    g.holes.push({ entrance: a, exit: b });
  }
  return true;
}

function dirOf(a: Cell, b: Cell): Dir {
  if (b.x > a.x) return 1;
  if (b.x < a.x) return 3;
  if (b.y > a.y) return 2;
  return 0;
}

/** A random pencil grown from an empty cell (tail first). */
function randomPencil(g: Grow, id: number, minLen: number): ArrowDef | null {
  const { w, h, maxLen } = { ...g.slot };
  const starts = emptyCells(g);
  if (!starts.length) return null;
  const len = g.rng.int(minLen, Math.max(minLen, maxLen));
  const cells: Cell[] = [g.rng.pick(starts)];
  const used = new Set([cells[0].y * w + cells[0].x]);
  let dir: Dir = g.rng.int(0, 3) as Dir;
  while (cells.length < len) {
    const last = cells[cells.length - 1];
    const options: Dir[] = [];
    for (const d of [0, 1, 2, 3] as Dir[]) {
      const x = last.x + DX[d];
      const y = last.y + DY[d];
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      if (g.occ[y * w + x] !== EMPTY || used.has(y * w + x)) continue;
      options.push(d);
    }
    if (!options.length) break;
    // Mostly straight on, sometimes a bend.
    const next: Dir = options.includes(dir) && g.rng.next() < 0.62 ? dir : g.rng.pick(options);
    dir = next;
    const c = { x: last.x + DX[next], y: last.y + DY[next] };
    cells.push(c);
    used.add(c.y * w + c.x);
  }
  if (cells.length < Math.max(2, minLen)) return null;
  const a: ArrowDef = { id, cells, dir: dirOf(cells[cells.length - 2], cells[cells.length - 1]), color: 0 };
  return arrowGeometryErrors(w, h, a).length ? null : a;
}

/** A taped partner: the same pencil shifted one cell sideways. */
function partnerFor(g: Grow, a: ArrowDef, id: number): ArrowDef | null {
  const { w, h } = g.slot;
  const side = a.dir % 2 === 0 ? [1, 3] : [0, 2];
  for (const s of g.rng.next() < 0.5 ? side : side.slice().reverse()) {
    const cells = a.cells.map((c) => ({ x: c.x + DX[s], y: c.y + DY[s] }));
    if (cells.some((c) => c.x < 0 || c.y < 0 || c.x >= w || c.y >= h || g.occ[c.y * w + c.x] !== EMPTY || a.cells.some((d) => d.x === c.x && d.y === c.y))) continue;
    const b: ArrowDef = { id, cells, dir: a.dir, color: 0 };
    if (arrowGeometryErrors(w, h, b).length) continue;
    if (!tapeAnchor(a, b)) continue;
    return b;
  }
  return null;
}

function put(g: Grow, a: ArrowDef): void {
  for (const c of a.cells) g.occ[c.y * g.slot.w + c.x] = a.id;
  g.arrows.push(a);
}

function take(g: Grow, a: ArrowDef): void {
  for (const c of a.cells) g.occ[c.y * g.slot.w + c.x] = EMPTY;
  g.arrows.splice(g.arrows.indexOf(a), 1);
}

/**
 * Cross-mechanic links: on a board with two or more mechanics, each one must
 * change another's escape somewhere. Returns the mechanics that don't.
 */
const LINKS: Record<'D' | 'R' | 'T' | 'H' | 'G', Interaction[]> = {
  D: ['DR', 'HD', 'TD', 'DX', 'DG'],
  R: ['DR', 'HR'],
  T: ['HT', 'TD', 'TT', 'GT'],
  H: ['HR', 'HD', 'HT', 'DX', 'HX', 'HE', 'GH', 'GX'],
  G: ['GB', 'GG', 'GH', 'GX', 'GT', 'DG'],
};
export function unlinkedMechanics(r: LevelReport, slot: Slot): string[] {
  const count = { D: slot.doubles, R: slot.rubbers, T: slot.tapes, H: slot.holes, G: slot.ghosts };
  const present = (['D', 'R', 'T', 'H', 'G'] as const).filter((m) => count[m] > 0);
  if (present.length < 2) return [];
  return present.filter((m) => !LINKS[m].some((i) => r.interactions.includes(i)));
}

/** How good a (partial or finished) board is to play, beyond raw thinking. */
export function interest(r: LevelReport, slot: Slot): number {
  const focus = slot.focus.filter((i) => r.interactions.includes(i)).length;
  const cross = r.interactions.filter((i) => !slot.focus.includes(i) && !['TP', 'XL'].includes(i)).length;
  const matters = [...r.usage.holeUsed, ...r.usage.rubberBlocks].filter(Boolean).length;
  const doubles = r.usage.doubleChoice.filter(Boolean).length;
  const tapes = r.usage.tapeMatters.filter(Boolean).length / 2;
  const ghosts = r.usage.ghostMatters.filter(Boolean).length;
  return (
    1.6 * (1 - r.avgSafeShare) +
    0.9 * Math.min(2, r.avgLooksFree) +
    (slot.holes ? 2.2 * Math.min(0.6, r.trapShare) + 0.35 * Math.min(3, r.startTraps) : 0) +
    0.25 * r.forcedShare +
    0.5 * matters + 0.5 * doubles + 0.5 * tapes + 0.6 * ghosts +
    1.2 * focus + 0.3 * cross -
    0.8 * unlinkedMechanics(r, slot).length -
    0.12 * Math.log10(Math.max(1, r.solutions))
  );
}

/**
 * Pencils with a clear path at the start (ghosts excluded: they are locked),
 * and loose ones: clear, in nobody's way, and not part of a ghost or taped
 * pair, so taking them never matters.
 */
export function looseness(b: CheckBoard): { free: number; loose: number } {
  const g = blockerGraph(b.width, b.height, b.arrows as ArrowDef[], b.rubbers ?? [], b.holes ?? []);
  const holdsBack = new Set<number>();
  for (const bs of g.values()) for (const id of bs) holdsBack.add(id);
  const paired = new Set<number>();
  for (const a of b.arrows) if (a.ghostFrom !== undefined) { paired.add(a.id); paired.add(a.ghostFrom); }
  let free = 0;
  let loose = 0;
  for (const a of b.arrows) {
    const clear = !(g.get(a.id) ?? []).length;
    if (clear && a.ghostFrom === undefined) free++;
    if (clear && !holdsBack.has(a.id) && !paired.has(a.id) && a.tape === undefined) loose++;
  }
  return { free, loose };
}

/** Quality gates: a board must pass all of them to ship. */
export function gateIssues(r: LevelReport, b: CheckBoard, slot: Slot): string[] {
  const out: string[] = [];
  for (const hit of tapedPortalConflicts(b)) {
    out.push(`pencil ${hit.pencil} (taped to ${hit.partner}) crosses portal ${hit.portal + 1} ${hit.end}`);
  }
  if (!r.solvable) out.push('not winnable');
  const n = b.arrows.length;
  if (n < slot.pencils[0] || n > slot.pencils[1]) out.push(`pencils ${n}`);
  if (b.arrows.filter((a) => a.double).length !== slot.doubles) out.push('doubles');
  if (b.arrows.filter((a) => a.tape !== undefined).length !== slot.tapes * 2) out.push('tapes');
  if ((b.rubbers ?? []).length !== slot.rubbers) out.push('rubbers');
  if ((b.holes ?? []).length !== slot.holes) out.push('holes');
  if (b.arrows.filter((a) => a.ghostFrom !== undefined).length !== slot.ghosts) out.push('ghosts');
  if (!r.solvable) return out;
  r.usage.holeUsed.forEach((u, i) => { if (!u) out.push(`hole ${i} never used`); });
  r.usage.rubberBlocks.forEach((u, i) => { if (!u) out.push(`rubber ${i} blocks nothing`); });
  b.arrows.forEach((a, i) => {
    if (a.double && !r.usage.doubleChoice[i]) out.push(`double ${a.id} has no choice`);
    if (a.tape !== undefined && !r.usage.tapeMatters[i]) out.push(`tape ${a.id} never matters`);
  });
  // Ghost pairs, the campaign's mechanic schedule and its every-level-from-20 rule.
  out.push(...campaignMechanicErrors({ level: slot.level, arrows: b.arrows, rubbers: b.rubbers, holes: b.holes }, r.usage));
  // No tapping at random: on average at most this share of targets is a good move.
  const small = slot.pencils[1] <= 5;
  const cap = slot.level < 10 ? 0.62 : slot.breather || small ? 0.55 : slot.level < 30 ? 0.5 : 0.45;
  if (r.avgSafeShare > cap) out.push(`safe share ${r.avgSafeShare.toFixed(2)}`);
  // The opening: never a wall of free moves.
  if (r.startSafe > Math.max(2, Math.ceil(r.startTargets * (slot.level < 10 ? 0.5 : 0.34)))) out.push(`opening ${r.startSafe}/${r.startTargets}`);
  if (slot.traps && r.trapPositions < slot.traps) out.push(`traps ${r.trapPositions}`);
  const freeCap = TIGHT_LEVELS[slot.level];
  if (freeCap !== undefined) {
    const { free, loose } = looseness(b);
    if (loose > 0) out.push(`${loose} loose pencil${loose > 1 ? 's' : ''}`);
    if (free > Math.floor(n * freeCap)) out.push(`${free} of ${n} pencils clear at the start`);
  }
  const orderCap = EARLY_ORDER_CAP[slot.level];
  if (orderCap !== undefined && r.solutions > orderCap) out.push(`order barely matters (${r.solutions} winning orders)`);
  // The level is about its focus interactions, and mechanics must work on each other.
  for (const i of slot.focus) if (!r.interactions.includes(i)) out.push(`no ${i}`);
  for (const m of unlinkedMechanics(r, slot)) out.push(`${m} unlinked`);
  if (slot.traps && r.startTraps + r.trapPositions === 0) out.push('no decisions');
  return out;
}

function colorize(rng: Rng, w: number, arrows: ArrowDef[]): void {
  const at = new Map<number, ArrowDef>();
  for (const a of arrows) for (const c of a.cells) at.set(c.y * w + c.x, a);
  // A ghost and its match share a colour (and a pattern) that no other pencil has.
  const pairColors = new Map<number, number>();
  const all = PALETTE.map((_, i) => i);
  for (const ghost of arrows) {
    if (ghost.ghostFrom === undefined) continue;
    const free = all.filter((i) => ![...pairColors.values()].includes(i));
    const c = rng.pick(free);
    pairColors.set(ghost.id, c);
    pairColors.set(ghost.ghostFrom, c);
  }
  const reserved = new Set(pairColors.values());
  for (const a of arrows) {
    const pc = pairColors.get(a.id);
    if (pc !== undefined) {
      a.color = pc;
      continue;
    }
    const near = new Set<number>(reserved);
    for (const c of a.cells) for (const d of [0, 1, 2, 3]) {
      const o = at.get((c.y + DY[d]) * w + c.x + DX[d]);
      if (o && o !== a && o.id < a.id) near.add(o.color);
    }
    const options = all.filter((i) => !near.has(i));
    const spare = all.filter((i) => !reserved.has(i));
    a.color = rng.pick(options.length ? options : spare.length ? spare : all);
  }
}

export function growCandidate(slot: Slot, seed: number): { b: CheckBoard; r: LevelReport; mask?: string[] } | null {
  const rng = new Rng(seed);
  const mask = makeMask(slot.shape, slot.w, slot.h);
  const occ = new Int16Array(slot.w * slot.h).fill(EMPTY);
  if (mask) mask.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '.') occ[y * slot.w + x] = CUT; }));
  const g: Grow = { slot, rng, mask, occ, arrows: [], rubbers: [], holes: [] };
  if (!placeFixtures(g)) return null;
  const target = rng.int(slot.pencils[0], slot.pencils[1]);
  let doubles = slot.doubles;
  let tapes = slot.tapes;
  let ghosts = slot.ghosts;
  let mark = 1;
  let id = 0;
  let fails = 0;
  while (g.arrows.length < target && fails < 14) {
    const left = target - g.arrows.length;
    // Special pencils go in early, while there is room to place them well.
    const specials = tapes * 2 + ghosts * 2 + doubles;
    const wantTape = tapes > 0 && left >= 2 && (rng.next() < 0.5 || left <= specials);
    const wantGhost = !wantTape && ghosts > 0 && left >= 2 && (rng.next() < 0.5 || left <= specials);
    const wantDouble = !wantTape && !wantGhost && doubles > 0 && (rng.next() < 0.5 || left <= specials);
    let best: { add: ArrowDef[]; score: number } | null = null;
    for (let k = 0; k < 14 + fails * 4; k++) {
      const a = randomPencil(g, id, wantDouble ? 4 : 2);
      if (!a) continue;
      const add = [a];
      if (wantDouble) {
        a.double = true;
        if (!doubleFits(a) || arrowGeometryErrors(slot.w, slot.h, a).length) continue;
      }
      put(g, a);
      if (wantTape) {
        const b = partnerFor(g, a, id + 1);
        if (!b) { take(g, a); continue; }
        a.tape = b.id;
        b.tape = a.id;
        if (tapedPortalConflicts({ ...board(g), arrows: [a, b] }).length) {
          take(g, a);
          continue;
        }
        put(g, b);
        add.push(b);
      }
      if (wantGhost) {
        // A ghost pair: `a` is the match, the ghost waits for it.
        const b = randomPencil(g, id + 1, 2);
        if (!b) { take(g, a); continue; }
        a.ghostMark = mark;
        b.ghostMark = mark;
        b.ghostFrom = a.id;
        put(g, b);
        add.push(b);
      }
      const r = checkLevel(board(g));
      if (r.solvable) {
        // While growing, a rubber or hole that matters is worth a lot: they are placed first and need pencils aimed at them.
        const idle = r.usage.rubberBlocks.filter((u) => !u).length + r.usage.holeUsed.filter((u) => !u).length +
          g.arrows.filter((p, i) => p.ghostFrom !== undefined && !r.usage.ghostMatters[i]).length;
        const score = interest(r, slot) - 1.5 * idle + rng.next() * 0.35;
        if (!best || score > best.score) best = { add: add.map((p) => ({ ...p, cells: p.cells.slice() })), score };
      }
      for (const p of add) take(g, p);
      delete a.tape;
      delete a.ghostMark;
    }
    if (!best) { fails++; continue; }
    for (const p of best.add) put(g, p);
    id += best.add.length;
    if (best.add.length === 2 && best.add[1].ghostFrom !== undefined) {
      ghosts--;
      mark++;
    } else if (best.add.length === 2) tapes--;
    else if (best.add[0].double) doubles--;
  }
  const b = board(g);
  colorize(rng, slot.w, g.arrows);
  return { b, r: checkLevel(b), mask };
}

/* ------------------------------------------------------------ hand levels */

function handLevel(slot: Slot): CuratedLevel {
  const src: { width: number; height: number; arrows: ArrowDef[]; rubbers?: Rubber[]; holes?: PencilHole[] } =
    slot.hand === 'tutorial1' ? TUTORIAL_LEVELS[1] :
    slot.hand === 'tutorial2' ? TUTORIAL_LEVELS[2] :
    slot.hand === 'hole' ? HOLE_TUTORIAL :
    slot.hand === 'rubber' ? RUBBER_TUTORIAL :
    slot.hand === 'tape' ? TAPE_TUTORIAL :
    MECHANIC_TUTORIALS.double;
  const holes = src.holes ?? [];
  return {
    level: slot.level, idea: slot.idea, width: src.width, height: src.height,
    arrows: src.arrows.map((a) => ({ ...a, cells: a.cells.map((c) => ({ ...c })) })),
    rubbers: (src.rubbers ?? []).map((r) => ({ ...r })),
    holes: holes.map((h) => ({ entrance: { ...h.entrance }, exit: { ...h.exit } })),
    hand: slot.hand, breather: false, showcase: false, seed: 0, candidates: 0,
  };
}

/* ------------------------------------------------------------------- main */

export function curate(slot: Slot, budget = 60): { level: CuratedLevel; report: LevelReport; issues: string[] } {
  if (slot.hand) {
    const level = handLevel(slot);
    const report = checkLevel({ ...level, oneUseHoles: true, twoWayHoles: true });
    return { level, report, issues: report.solvable ? [] : ['not winnable'] };
  }
  const edit = LEVEL_EDITS[slot.level];
  if (edit) {
    const c = growCandidate({ ...slot, pencils: edit.grow, ...(edit.holes ? { holes: 0 } : {}) }, edit.seed);
    if (!c) throw new Error(`level ${slot.level}: the edit's seed no longer grows a board`);
    const trimLeft = edit.trimLeft ?? 0;
    const shift = <T extends Cell>(cell: T): T => ({ ...cell, x: cell.x - trimLeft });
    const b: CheckBoard = {
      ...c.b,
      width: c.b.width - trimLeft,
      arrows: [...c.b.arrows, ...edit.add].map((a) => ({ ...a, cells: a.cells.map(shift) })),
      rubbers: c.b.rubbers?.map(shift),
      holes: (edit.holes ?? c.b.holes)?.map((h) => ({ entrance: shift(h.entrance), exit: shift(h.exit) })),
    };
    const r = checkLevel(b);
    const level: CuratedLevel = {
      level: slot.level, idea: slot.idea, width: b.width, height: b.height,
      boardMask: edit.boardMask ?? c.mask?.map((row) => row.slice(trimLeft)),
      arrows: b.arrows as ArrowDef[], rubbers: (b.rubbers ?? []) as Rubber[], holes: (b.holes ?? []) as PencilHole[],
      breather: slot.breather, showcase: slot.showcase, seed: edit.seed, candidates: 1,
    };
    return { level, report: r, issues: gateIssues(r, b, slot) };
  }
  type Pick = { b: CheckBoard; r: LevelReport; mask?: string[]; seed: number; fit: number };
  let best: Pick | null = null;
  let fallback: (Pick & { issues: string[] }) | null = null;
  let tried = 0;
  const base = hashString(`PencilOut::curated::v7::${slot.level}`);
  for (let i = 0; i < budget * 4 && (tried < budget || !best); i++) {
    const seed = (base + i * 7919) >>> 0;
    const c = growCandidate(slot, seed);
    if (!c) continue;
    tried++;
    const issues = gateIssues(c.r, c.b, slot);
    const miss = Math.abs(c.r.thinking - slot.think) / slot.think;
    const fit = miss * 10 - interest(c.r, slot);
    if (!issues.length) {
      if (!best || fit < best.fit) best = { ...c, seed, fit };
    } else if (!fallback || issues.length < fallback.issues.length) {
      fallback = { ...c, seed, fit, issues };
    }
  }
  const chosen = best ?? fallback;
  if (!chosen) throw new Error(`level ${slot.level}: no board fits this recipe (fixtures don't fit the board?)`);
  const level: CuratedLevel = {
    level: slot.level, idea: slot.idea, width: slot.w, height: slot.h, boardMask: chosen.mask,
    arrows: chosen.b.arrows as ArrowDef[], rubbers: (chosen.b.rubbers ?? []) as Rubber[], holes: (chosen.b.holes ?? []) as PencilHole[],
    breather: slot.breather, showcase: slot.showcase, seed: chosen.seed, candidates: tried,
  };
  return { level, report: chosen.r, issues: best ? [] : fallback?.issues ?? [] };
}

/** Curate a range of levels and write one file per level. */
export function runCurate(from: number, to: number, budget: number): void {
  mkdirSync(OUT, { recursive: true });
  for (const slot of PLAN.filter((s) => s.level >= from && s.level <= to)) {
    const t0 = performance.now();
    const { level, report, issues } = curate(slot, budget);
    const mechanicIssues = campaignMechanicErrors(level, report.usage);
    if (mechanicIssues.length || tapedPortalConflicts(level).length) {
      throw new Error(`Level ${slot.level}: ${mechanicIssues.join(', ') || 'a tape lane crosses a portal'}`);
    }
    writeFileSync(join(OUT, `${String(slot.level).padStart(3, '0')}.json`), JSON.stringify(level));
    const s = (performance.now() - t0) / 1000;
    console.log(
      `${slot.level}`.padStart(3), `${s.toFixed(1)}s`.padStart(6), `think ${report.thinking.toFixed(1)}/${slot.think}`,
      `safe ${report.avgSafeShare.toFixed(2)} looks ${report.avgLooksFree.toFixed(2)} traps ${report.trapPositions}/${report.startTraps}`,
      `open ${report.startSafe}/${report.startTargets} sol ${report.solutions}`, issues.length ? `ISSUES ${issues.join(', ')}` : '',
    );
  }
  // Merge every level built so far into the shipped file (compact: one level per line).
  const all = readdirSync(OUT).filter((f) => f.endsWith('.json')).sort().map((f) => readFileSync(join(OUT, f), 'utf8'));
  for (const json of all) {
    const level: CuratedLevel = JSON.parse(json);
    const report = checkLevel({ ...level, oneUseHoles: true, twoWayHoles: true });
    const issues = campaignMechanicErrors(level, report.usage);
    if (!report.solvable || issues.length || tapedPortalConflicts(level).length) {
      throw new Error(`Level ${level.level}: ${issues.join(', ') || 'unsolvable board or tape lane crossing a portal'}`);
    }
  }
  writeFileSync(SHIPPED, `[\n${all.join(',\n')}\n]\n`);
  console.log(`merged ${all.length} levels into src/levels/curatedLevels.json`);
}
