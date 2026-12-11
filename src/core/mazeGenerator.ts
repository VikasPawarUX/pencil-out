import { analyzePuzzle } from './analysis';
import { countBends, puzzleGeometryErrors } from './grid';
import { buildOcc, legalMoves, rayFrom, tipRay, vacate } from './moves';
import { Rng, hashString } from './rng';
import { simulateExtraction } from './solver';
import { ArrowDef, Cell, Dir, DX, DY } from './types';

export const MAZE_GENERATOR_VERSION = 7;

type Focus = 'winding' | 'chain' | 'single' | 'keystone' | 'converge' | 'distant' | 'interwoven' | 'silhouette' | 'scale' | 'expert';
type Route = [x: number, y: number, steps: string, color: number];
type Mask = 'rectangle' | 'arrow';
const DIRECTIONS = [0, 1, 2, 3] as const;
const STEP = 'URDL';
const PALETTE = [0, 1, 2, 3, 4, 5];

interface Profile {
  focus: Focus;
  width: number;
  height: number;
  length: [number, number];
  depth: number;
  openings: number;
  minVisual: number;
  maxForced: number;
  mask?: Mask;
}

const PROFILES: readonly Profile[] = [
  { focus: 'winding', width: 6, height: 5, length: [3, 7], depth: 2, openings: 3, minVisual: 18, maxForced: 0.85 },
  { focus: 'chain', width: 7, height: 5, length: [4, 9], depth: 4, openings: 2, minVisual: 20, maxForced: 0.92 },
  { focus: 'single', width: 7, height: 6, length: [4, 11], depth: 3, openings: 1, minVisual: 24, maxForced: 0.85 },
  { focus: 'keystone', width: 8, height: 6, length: [5, 13], depth: 4, openings: 3, minVisual: 25, maxForced: 0.85 },
  { focus: 'converge', width: 8, height: 7, length: [5, 14], depth: 4, openings: 3, minVisual: 26, maxForced: 0.85 },
  { focus: 'distant', width: 9, height: 7, length: [5, 17], depth: 4, openings: 3, minVisual: 29, maxForced: 0.85 },
  { focus: 'interwoven', width: 9, height: 8, length: [6, 19], depth: 5, openings: 3, minVisual: 34, maxForced: 0.85 },
  { focus: 'silhouette', width: 11, height: 9, length: [5, 18], depth: 4, openings: 3, minVisual: 27, maxForced: 0.85, mask: 'arrow' },
  { focus: 'scale', width: 11, height: 9, length: [6, 26], depth: 6, openings: 3, minVisual: 34, maxForced: 0.85 },
  { focus: 'expert', width: 12, height: 10, length: [6, 30], depth: 7, openings: 3, minVisual: 38, maxForced: 0.85 },
];

export interface MazeDiagnostics {
  focus: Focus;
  mask: Mask;
  maskRows: string[];
  reverseOrder: number[];
  depths: number[];
  keystone: number;
  keystoneReach: number;
  bottlenecks: number;
  branches: number;
  distant: number;
  inward: number;
  parallel: number;
  nestedTurns: number;
  maxLength: number;
  maxBends: number;
  meanBends: number;
  density: number;
  components: number;
  meanChoices: number;
  forced: number;
  peakChoices: number;
  structural: number;
  visual: number;
  scale: number;
  rejections: Record<string, number>;
}

export interface MazeBoard {
  width: number;
  height: number;
  seed: number;
  attempt: number;
  attempts: number;
  routes: Route[];
  diagnostics: MazeDiagnostics;
}

interface Site {
  head: number;
  tail: number;
  dir: Dir;
  ray: number[];
}
interface Layout {
  arrows: ArrowDef[];
  dependents: number[][];
}
const toCell = (key: number, width: number): Cell => ({ x: key % width, y: Math.floor(key / width) });
const keyOf = (cell: Cell, width: number) => cell.y * width + cell.x;

function maskFor(profile: Profile): string[] {
  const { width, height } = profile;
  if (profile.mask === 'arrow') return [
    '......#....', '......##...', '......###..',
    '##########.', '###########', '##########.',
    '......###..', '......##...', '......#....',
  ];
  return Array.from({ length: height }, () => '#'.repeat(width));
}

function sitesFor(rows: readonly string[]) {
  const width = rows[0].length;
  const height = rows.length;
  const cells = rows.join('');
  const neighbors = Array.from(cells, (_, key) => DIRECTIONS.map((dir) => {
    const { x, y } = toCell(key, width);
    const nx = x + DX[dir];
    const ny = y + DY[dir];
    if (nx < 0 || nx >= width || ny < 0 || ny >= height) return -1;
    const next = ny * width + nx;
    return cells[next] === '#' ? next : -1;
  }));
  const sites: Site[] = [];
  for (let head = 0; head < cells.length; head++) {
    if (cells[head] !== '#') continue;
    for (const dir of DIRECTIONS) {
      const tail = neighbors[head][(dir + 2) % 4];
      if (tail >= 0) sites.push({ head, tail, dir, ray: rayFrom(width, height, toCell(head, width), dir).map((cell) => keyOf(cell, width)) });
    }
  }
  return { sites, neighbors, area: Array.from(cells).filter((c) => c === '#').length };
}

function grow(site: Site, size: number, occupancy: Int16Array, neighbors: number[][], rng: Rng): number[] {
  const excluded = new Set(site.ray);
  const used = new Set([site.head, site.tail]);
  const path = [site.head, site.tail];
  let longest = path.slice();
  let visits = 0;
  const extend = (previousDir: number): boolean => {
    if (++visits > size * 2 || path.length >= size) return path.length >= size;
    const options = neighbors[path[path.length - 1]].flatMap((cell, dir) => {
      if (cell < 0 || occupancy[cell] >= 0 || used.has(cell) || excluded.has(cell)) return [];
      const contact = neighbors[cell].filter((n) => n >= 0 && occupancy[n] >= 0).length;
      const onward = neighbors[cell].filter((n) => n >= 0 && occupancy[n] < 0 && !used.has(n) && !excluded.has(n)).length;
      const score = rng.next() * 3 + contact * 0.55 + onward * 0.3 + (dir !== previousDir ? 0.5 : 0);
      return [{ cell, dir, score }];
    }).sort((a, b) => b.score - a.score);
    for (const { cell, dir } of options) {
      used.add(cell);
      path.push(cell);
      if (path.length > longest.length) longest = path.slice();
      if (extend(dir)) return true;
      path.pop();
      used.delete(cell);
      if (visits > size * 2) return false;
    }
    return false;
  };
  extend((site.dir + 2) % 4);
  return longest.reverse();
}

function construct(profile: Profile, grid: ReturnType<typeof sitesFor>, rng: Rng): Layout {
  const { width, height, focus, length } = profile;
  const occ = new Int16Array(width * height).fill(-1);
  const arrows: ArrowDef[] = [];
  const dependents: number[][] = [];
  const downstream: Set<number>[] = [];
  const branchDepth: number[] = [];
  const sightlines = Array.from(occ, () => [] as number[]);
  const blocked = new Set<number>();
  const directions = [0, 0, 0, 0];
  let filled = 0;
  while (filled < grid.area * 0.89 && arrows.length < 24) {
    const sites = grid.sites.filter(({ head, tail, ray }) => occ[head] < 0 && occ[tail] < 0 && ray.every((cell) => occ[cell] < 0));
    if (!sites.length) break;
    rng.shuffle(sites);
    const size = arrows.length % 4 === 3 ? rng.int(3, length[0]) : rng.int(...length);
    let best: { path: number[]; site: Site; blocks: Set<number>; score: number } | undefined;
    for (const site of sites.slice(0, 38)) {
      const path = grow(site, size, occ, grid.neighbors, rng);
      if (path.length < 3) continue;
      const blocks = new Set(path.flatMap((cell) => sightlines[cell]));
      const cascade = new Set([...blocks].flatMap((id) => [id, ...downstream[id]]));
      const unopened = [...blocks].filter((id) => !blocked.has(id)).length;
      const depth = Math.max(0, ...[...blocks].map((id) => branchDepth[id] + 1));
      const contacts = path.reduce((sum, cell) => sum + grid.neighbors[cell].filter((n) => n >= 0 && occ[n] >= 0).length, 0);
      const distance = [...blocks].filter((id) => {
        const ray = tipRay(width, height, arrows[id], 0);
        return ray.findIndex((cell) => path.includes(keyOf(cell, width))) >= 3 && !ray.slice(0, 3).some((cell) => occ[keyOf(cell, width)] >= 0);
      }).length;
      const structure = blocks.size * (focus === 'converge' ? 4 : 2.5) + depth * (focus === 'chain' || focus === 'expert' ? 2.5 : 1)
        + unopened * (focus === 'single' ? 5 : 2) + cascade.size * (focus === 'keystone' ? 1.75 : 0.25);
      const score = path.length * 1.6 + structure + contacts * (focus === 'interwoven' ? 0.75 : 0.36)
        + distance * (focus === 'distant' ? 9 : 1.25) + site.ray.length * 0.2 - directions[site.dir] * 0.55 + rng.next();
      if (!best || score > best.score) best = { path, site, blocks, score };
    }
    if (!best) break;
    const { path, site, blocks } = best;
    const id = arrows.length;
    const contacts = new Map<number, number>();
    for (const cell of path) for (const n of grid.neighbors[cell]) {
      const neighbor = occ[n];
      if (neighbor >= 0) {
        const color = arrows[neighbor].color;
        contacts.set(color, (contacts.get(color) ?? 0) + 1);
      }
    }
    const color = rng.shuffle(PALETTE.slice(0, 5)).sort((a, b) => (contacts.get(a) ?? 0) - (contacts.get(b) ?? 0))[0];
    arrows.push({ id, dir: site.dir, color, cells: path.map((cell) => toCell(cell, width)) });
    dependents.push([...blocks].sort((a, b) => a - b));
    downstream.push(new Set([...blocks].flatMap((other) => [other, ...downstream[other]])));
    branchDepth.push(Math.max(0, ...[...blocks].map((other) => branchDepth[other] + 1)));
    for (const cell of path) occ[cell] = id;
    for (const cell of site.ray) sightlines[cell].push(id);
    for (const other of blocks) blocked.add(other);
    directions[site.dir]++;
    filled += path.length;
  }
  return { arrows, dependents };
}

/** Independent reconstruction: every occupied cell in the complete ray contributes an edge. */
export function reconstructMazeGraph(width: number, height: number, arrows: readonly ArrowDef[]) {
  const occ = buildOcc(width, height, arrows);
  const blockers = arrows.map((arrow) => [...new Set(tipRay(width, height, arrow, 0)
    .map((cell) => occ[keyOf(cell, width)]).filter((id) => id >= 0 && id !== arrow.id))].sort((a, b) => a - b));
  const dependents = arrows.map(() => [] as number[]);
  blockers.forEach((ids, target) => ids.forEach((id) => dependents[id].push(target)));
  // Kahn's algorithm computes the longest mandatory dependency depth as it sorts.
  const remaining = blockers.map((ids) => ids.length);
  const queue = arrows.filter(({ id }) => remaining[id] === 0).map(({ id }) => id);
  const depths = arrows.map(() => 0);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    for (const dependent of dependents[id]) {
      depths[dependent] = Math.max(depths[dependent], depths[id] + 1);
      if (--remaining[dependent] === 0) queue.push(dependent);
    }
  }
  return { blockers, dependents, depths, acyclic: queue.length === arrows.length };
}

function sampleChoices(width: number, height: number, arrows: ArrowDef[], rng: Rng, order?: number[]): number[] {
  const occ = buildOcc(width, height, arrows);
  const left = new Map(arrows.map((arrow) => [arrow.id, arrow]));
  const choices: number[] = [];
  while (left.size) {
    const moves = legalMoves(width, height, occ, left);
    const move = order ? moves.find(({ id }) => id === order[choices.length]) : rng.pick(moves);
    if (!move) throw new Error('A recorded or sampled solution could not be replayed');
    const arrow = left.get(move.id)!;
    if (!simulateExtraction(width, height, occ, arrow)) throw new Error('Escape rules disagree with independent extraction');
    choices.push(moves.length);
    vacate(width, occ, [arrow]);
    left.delete(arrow.id);
  }
  return choices;
}

function inspect(profile: Profile, rows: string[], layout: Layout, rng: Rng): Omit<MazeDiagnostics, 'rejections'> {
  const { width, height, focus } = profile;
  const { arrows } = layout;
  const graph = reconstructMazeGraph(width, height, arrows);
  if (!graph.acyclic || JSON.stringify(graph.dependents) !== JSON.stringify(layout.dependents)) {
    throw new Error('Placement DAG disagrees with reconstructed geometry');
  }
  const analysis = analyzePuzzle(width, height, arrows);
  if (!analysis.solvable) throw new Error('Generated maze is not solvable');
  const reverseOrder = arrows.map(({ id }) => id).reverse();
  const choices = sampleChoices(width, height, arrows, rng, reverseOrder);
  const samples = [choices, ...Array.from({ length: 5 }, () => sampleChoices(width, height, arrows, rng))].flat();
  const meanChoices = samples.reduce((a, b) => a + b, 0) / samples.length;
  const forced = samples.filter((count) => count === 1).length / samples.length;
  const peakChoices = Math.max(...samples);
  const reaches = arrows.map(({ id }) => {
    const seen = new Set<number>();
    const pending = [...graph.dependents[id]];
    while (pending.length) {
      const next = pending.pop()!;
      if (!seen.has(next)) {
        seen.add(next);
        pending.push(...graph.dependents[next]);
      }
    }
    return seen.size;
  });
  const keystoneReach = Math.max(...reaches);
  const occ = buildOcc(width, height, arrows);
  const distant = arrows.filter((a) => tipRay(width, height, a, 0).findIndex((cell) => occ[keyOf(cell, width)] >= 0) >= 3).length;
  const inward = arrows.filter((a) => {
    const { x, y } = a.cells[a.cells.length - 1];
    return DX[a.dir] * (width - 1 - 2 * x) + DY[a.dir] * (height - 1 - 2 * y) > 0;
  }).length / arrows.length;
  const tangents = new Uint8Array(width * height);
  for (const a of arrows) for (let i = 1; i < a.cells.length; i++) {
    const from = a.cells[i - 1];
    const to = a.cells[i];
    const axis = from.x === to.x ? 1 : 2;
    tangents[keyOf(from, width)] |= axis;
    tangents[keyOf(to, width)] |= axis;
  }
  let parallel = 0;
  let nestedTurns = 0;
  for (let k = 0; k < occ.length; k++) {
    if (occ[k] < 0) continue;
    const pairs = [k % width < width - 1 ? k + 1 : -1, k + width < occ.length ? k + width : -1];
    for (const next of pairs) {
      if (next < 0 || occ[next] < 0 || occ[k] === occ[next]) continue;
      if (tangents[k] & tangents[next] & (next - k === 1 ? 1 : 2)) parallel++;
      if (tangents[k] === 3 && tangents[next] === 3) nestedTurns++;
    }
  }
  const area = rows.join('').split('').filter((cell) => cell === '#').length;
  const density = analysis.occupancy * width * height / area;
  const bends = arrows.map(countBends);
  const meanBends = bends.reduce((sum, n) => sum + n, 0) / arrows.length;
  const bottlenecks = reaches.filter((reach, id) => reach >= arrows.length / 2 && graph.dependents[id].length <= 2).length;
  const branches = graph.dependents.filter((ids) => ids.length >= 2).length;
  const clusters = new Set(arrows.map(({ id }) => id));
  let components = 0;
  while (clusters.size) {
    components++;
    const pending = [clusters.values().next().value!];
    for (const id of pending) if (clusters.delete(id)) pending.push(...graph.blockers[id], ...graph.dependents[id]);
  }
  const structural = Math.min(100, Math.max(...graph.depths) * 5 + forced * 12 +
    analysis.multiDeps * 2 + keystoneReach * 1.3 + bottlenecks * 2 + branches - meanChoices * 2);
  const visual = Math.min(100, analysis.avgLength * 2 + meanBends * 3 + parallel * 0.7 + nestedTurns * 0.6 +
    distant * 2 + inward * 10 + density * 12);
  const scale = Math.min(100, arrows.length * 2 + area * density * 0.35 + (width + height) * 0.5 + components * 2);
  return {
    focus, mask: profile.mask ?? 'rectangle', maskRows: rows, reverseOrder, depths: graph.depths,
    keystone: reaches.indexOf(keystoneReach), keystoneReach, bottlenecks, branches, distant, inward, parallel, nestedTurns,
    maxLength: Math.max(...arrows.map((a) => a.cells.length)), maxBends: Math.max(...bends), meanBends,
    density, components, meanChoices, forced, peakChoices, structural, visual, scale,
  };
}

function reject(profile: Profile, arrows: ArrowDef[], d: Omit<MazeDiagnostics, 'rejections'>): string | undefined {
  const openings = d.depths.filter((n) => n === 0).length;
  if (d.density < (profile.mask ? 0.79 : 0.68)) return 'coverage';
  if (Math.max(...d.depths) < profile.depth || d.structural < profile.depth * 5 + 3) return 'structure';
  if (openings > profile.openings || d.peakChoices > Math.max(4, Math.ceil(arrows.length * 0.48))) return 'too many options';
  if (d.forced > profile.maxForced || (profile.focus === 'single' && openings !== 1)) return 'move pattern';
  if (d.visual < profile.minVisual || d.meanBends < 1.3 || d.inward < 0.16 || d.parallel < 3 ||
      new Set(arrows.map(({ dir }) => dir)).size < 3) return 'visual';
  if (profile.focus === 'keystone' && d.keystoneReach < arrows.length * 0.6) return 'keystone reach';
  if (profile.focus === 'converge' && reconstructMazeGraph(profile.width, profile.height, arrows).blockers.filter((b) => b.length >= 2).length < 2) return 'converging paths';
  if (profile.focus === 'distant' && d.distant < 2) return 'distant blockers';
  if (profile.focus === 'interwoven' && d.parallel < 14) return 'parallel paths';
  if (profile.focus === 'scale' && d.maxLength < 18) return 'long paths';
  if (profile.focus === 'expert' && (d.maxLength < 20 || d.parallel < 18 || d.distant < 1)) return 'combined challenge';
  return undefined;
}

function serialize(arrows: ArrowDef[]): Route[] {
  return arrows.map(({ cells, color }) => {
    const steps = cells.slice(1).map((cell, index) => {
      const prev = cells[index];
      return STEP[DIRECTIONS.find((dir) => prev.x + DX[dir] === cell.x && prev.y + DY[dir] === cell.y)!];
    }).join('');
    return [cells[0].x, cells[0].y, steps, color];
  });
}

/** Offline only. A failed search is explicit and cannot ship a trivial board. */
export function generateMazePlaytestBoard(level: number, attempts = 480): MazeBoard {
  const profile = PROFILES[level - 1];
  if (!profile) throw new RangeError('The maze playtest contains exactly ten levels');
  const rows = maskFor(profile);
  const grid = sitesFor(rows);
  const rejections: Record<string, number> = {};
  let best: MazeBoard | undefined;
  let bestScore = -Infinity;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const seed = hashString(`pencil-out-maze/${MAZE_GENERATOR_VERSION}/${level}/${attempt}`);
    const rng = new Rng(seed);
    const layout = construct(profile, grid, rng);
    const { arrows } = layout;
    const errors = puzzleGeometryErrors(profile.width, profile.height, arrows);
    if (arrows.length < 4 || errors.length) {
      rejections.geometry = (rejections.geometry ?? 0) + 1;
      continue;
    }
    const metrics = inspect(profile, rows, layout, rng);
    const reason = reject(profile, arrows, metrics);
    if (reason) {
      rejections[reason] = (rejections[reason] ?? 0) + 1;
      continue;
    }
    const overshoot = Math.max(0, Math.max(...metrics.depths) - profile.depth - 1);
    const score = metrics.visual + metrics.structural * 0.65 + metrics.distant * (profile.focus === 'distant' ? 3 : 1) - overshoot * (level === 1 ? 25 : 7);
    if (score > bestScore) {
      best = { width: profile.width, height: profile.height, seed, attempt, attempts, routes: serialize(arrows), diagnostics: { ...metrics, rejections } };
      bestScore = score;
    }
  }
  if (!best) throw new Error(`Level ${level} (${profile.focus}): no acceptable maze: ${JSON.stringify(rejections)}`);
  return best;
}
