import { campaignMechanicErrors } from '../core/ghostLayout';
import { CURATED_GENERATOR_VERSION, DIFFICULTY_PROFILES } from '../config';
import { boardPlacementErrors, tapedPortalConflicts } from '../core/boardLayout';
import { puzzleGeometryErrors } from '../core/grid';
import { checkLevel } from '../core/levelCheck';
import { diversityIssues, generateLevel, levelFingerprint, profileTargets, structureMet } from '../core/generator';
import type { Composition } from '../core/shapes';
import { solve } from '../core/solver';
import type { LevelData } from '../core/types';

/**
 * Debug-only batch validation of generated levels. Feed levels in order with
 * `add` (the debug panel does it in small chunks so the page stays responsive;
 * `npm run validate` does it in one go), then read `report()`.
 */
export interface BatchReport {
  range: [number, number];
  count: number;
  unsolvable: number[];
  fallbacks: number[];
  /** Pairs of levels with identical layouts. */
  duplicates: [number, number][];
  /** Levels much harder than the levels just before them. */
  spikes: { level: number; score: number; recent: number }[];
  /** Levels clearly easier than their profile asks for. */
  tooEasy: { level: number; profile: string; why: string }[];
  ms: { avg: number; worst: number; worstLevel: number; total: number };
  plannedStructures: Record<string, number>;
  /** Share of levels whose board shows the trait their planned structure is about. */
  structureMet: number;
  observedStructures: Record<string, number>;
  /** Number of levels by count of pencils free at the start (5 = 5 or more). */
  openings: Record<string, number>;
  /** Average difficulty score per profile. */
  profiles: Record<string, { n: number; score: number; openings: number; depth: number; curvedPct: number; shapeTypes: number; dirs: number; dominantPct: number }>;
  /** Levels (tutorials excluded) that break a shape or direction rule. */
  invalid: { level: number; issues: string }[];
  /** Levels (tutorials excluded) with only straight pencils. */
  allStraight: number[];
  /** Pencils of each shape family over the whole range. */
  shapeMix: Record<string, number>;
  /** Neighbouring levels (tutorials excluded) that share a trait. */
  repeats: { size: number; leadShape: number; leadDir: number; structure: number; pairs: number };
  /** Three or more levels in a row led by the same shape family. */
  shapeStreaks: { from: number; to: number; shape: string }[];
  /** Special mechanics (generator v4): levels with each, and element totals. */
  mechanics: { classic: number; levels: Record<string, number>; double: number; rubber: number; tape: number; trapEnds: number; linkedTapes: number };
  /** Planned mechanics that had no valid place (level: note). */
  mechanicNotes: string[];
  /** Levels where a rubber sits in a single-headed pencil's only path, or a taped pair breaks its rules. */
  mechanicErrors: string[];
}

/** The shape family a board has most of ('' when two tie). */
export function leadShape(c: Composition): string {
  const e = Object.entries(c.shapeCounts).sort((a, b) => b[1] - a[1]);
  return e.length && e[0][1] > 0 && e[0][1] !== e[1]?.[1] ? e[0][0] : '';
}

/** The direction a board has most of (-1 when two tie). */
export function leadDir(c: Composition): number {
  const mx = Math.max(...c.dirCounts);
  const tops = c.dirCounts.filter((v) => v === mx).length;
  return tops === 1 ? c.dirCounts.indexOf(mx) : -1;
}

export class BatchValidator {
  private readonly levels: { lv: LevelData; ms: number; fp: string }[] = [];

  /** Generates and records one level. Returns the time it took in ms. */
  add(level: number): number {
    const t0 = performance.now();
    const lv = generateLevel(level);
    const ms = performance.now() - t0;
    this.levels.push({ lv, ms, fp: levelFingerprint(lv) });
    return ms;
  }

  report(): BatchReport {
    const L = this.levels;
    const r: BatchReport = {
      range: [L[0]?.lv.level ?? 0, L[L.length - 1]?.lv.level ?? 0],
      count: L.length,
      unsolvable: [],
      fallbacks: [],
      duplicates: [],
      spikes: [],
      tooEasy: [],
      ms: { avg: 0, worst: 0, worstLevel: 0, total: 0 },
      plannedStructures: {},
      structureMet: 0,
      observedStructures: {},
      openings: {},
      profiles: {},
      invalid: [],
      mechanics: { classic: 0, levels: {}, double: 0, rubber: 0, tape: 0, trapEnds: 0, linkedTapes: 0 },
      mechanicNotes: [],
      mechanicErrors: [],
      allStraight: [],
      shapeMix: {},
      repeats: { size: 0, leadShape: 0, leadDir: 0, structure: 0, pairs: 0 },
      shapeStreaks: [],
    };
    let streak = { from: 0, to: 0, shape: '' };
    const closeStreak = () => {
      if (streak.shape && streak.to - streak.from >= 2) r.shapeStreaks.push({ ...streak });
    };
    const seen = new Map<string, number>();
    const inc = (o: Record<string, number>, k: string) => (o[k] = (o[k] ?? 0) + 1);
    L.forEach(({ lv, ms, fp }, i) => {
      const m = lv.metrics;
      const curated = lv.generatorVersion === CURATED_GENERATOR_VERSION;
      const exact = curated ? checkLevel(lv) : undefined;
      const solvable = exact ? exact.solvable : solve(lv.width, lv.height, lv.arrows, lv.rubbers).solvable;
      if (!solvable) r.unsolvable.push(lv.level);
      if (exact) for (const issue of campaignMechanicErrors(lv, exact.usage)) r.mechanicErrors.push(`${lv.level}: ${issue}`);
      const geo = [...puzzleGeometryErrors(lv.width, lv.height, lv.arrows, lv.rubbers), ...boardPlacementErrors(lv)];
      if (geo.length) r.mechanicErrors.push(`${lv.level}: ${geo[0]}`);
      for (const hit of tapedPortalConflicts(lv)) {
        r.mechanicErrors.push(`${lv.level}: pencil ${hit.pencil} crosses portal ${hit.portal + 1} ${hit.end}`);
      }
      if (!lv.mechanics) r.mechanics.classic++;
      for (const k of lv.mechanics ?? []) inc(r.mechanics.levels, k);
      r.mechanics.double += m.special.double;
      r.mechanics.rubber += m.special.rubber;
      r.mechanics.tape += m.special.tape;
      r.mechanics.trapEnds += m.special.trapEnds;
      r.mechanics.linkedTapes += m.special.linkedTapes;
      for (const n of lv.mechanicNotes ?? []) r.mechanicNotes.push(`${lv.level}: ${n}`);
      if (lv.fallback) r.fallbacks.push(lv.level);
      const dup = seen.get(fp);
      if (dup !== undefined) r.duplicates.push([dup, lv.level]);
      else seen.set(fp, lv.level);
      r.ms.total += ms;
      if (ms > r.ms.worst) {
        r.ms.worst = ms;
        r.ms.worstLevel = lv.level;
      }
      inc(r.plannedStructures, lv.plannedStructure);
      if (structureMet(lv.plannedStructure, m)) r.structureMet++;
      inc(r.observedStructures, m.structure);
      inc(r.openings, m.initialFree >= 5 ? '5+' : String(m.initialFree));
      const p = (r.profiles[lv.profile] ??= { n: 0, score: 0, openings: 0, depth: 0, curvedPct: 0, shapeTypes: 0, dirs: 0, dominantPct: 0 });
      p.n++;
      p.score += m.score;
      p.openings += m.initialFree;
      p.depth += m.depth;
      const c = m.composition;
      p.curvedPct += c.curvedPct;
      p.shapeTypes += c.shapeTypes;
      p.dirs += c.dirCounts.filter((x) => x > 0).length;
      p.dominantPct += c.dominantDirPct;
      for (const [k, v] of Object.entries(c.shapeCounts)) r.shapeMix[k] = (r.shapeMix[k] ?? 0) + v;

      // Shape and direction rules (hand-made tutorials are exempt).
      if (!curated && lv.level > 3 && lv.profile !== 'tutorial') {
        if (c.curved === 0) r.allStraight.push(lv.level);
        const issues = lv.validation ?? diversityIssues(lv.profile, lv.arrows.length, c);
        if (issues.length) r.invalid.push({ level: lv.level, issues: issues.join(', ') });
      }

      // Variety between neighbours.
      const before = L[i - 1]?.lv;
      if (before && before.level > 3 && lv.level > 3) {
        const pc = before.metrics.composition;
        r.repeats.pairs++;
        if (before.width === lv.width && before.height === lv.height) r.repeats.size++;
        if (leadShape(pc) && leadShape(pc) === leadShape(c)) r.repeats.leadShape++;
        if (leadDir(pc) >= 0 && leadDir(pc) === leadDir(c)) r.repeats.leadDir++;
        if (before.plannedStructure === lv.plannedStructure) r.repeats.structure++;
      }
      const ls = lv.level > 3 ? leadShape(c) : '';
      if (ls && ls === streak.shape && streak.to === lv.level - 1) streak.to = lv.level;
      else {
        closeStreak();
        streak = { from: lv.level, to: lv.level, shape: ls };
      }

      // Spike: well above the average of the previous 8 levels (tutorials excluded).
      const prev = L.slice(Math.max(0, i - 8), i).filter((x) => x.lv.profile !== 'tutorial');
      if (lv.profile !== 'tutorial' && prev.length >= 4) {
        const recent = prev.reduce((s, x) => s + x.lv.metrics.score, 0) / prev.length;
        if (m.score > recent * 1.6 + 15) r.spikes.push({ level: lv.level, score: Math.round(m.score), recent: Math.round(recent) });
      }

      // Too easy for the profile: more openings or less depth than asked, by a margin.
      if (lv.profile !== 'tutorial' && lv.level > 3) {
        const t = profileTargets(DIFFICULTY_PROFILES[lv.profile], m.arrowCount);
        const why: string[] = [];
        if (m.initialFree > t.open[1] + 1) why.push(`${m.initialFree} openings (max ${t.open[1]})`);
        if (m.depth < t.depth[0] - 1) why.push(`depth ${m.depth} (min ${t.depth[0]})`);
        if (why.length) r.tooEasy.push({ level: lv.level, profile: lv.profile, why: why.join(', ') });
      }
    });
    closeStreak();
    r.ms.avg = L.length ? r.ms.total / L.length : 0;
    r.structureMet = L.length ? r.structureMet / L.length : 0;
    for (const p of Object.values(r.profiles)) {
      p.score = Math.round((p.score / p.n) * 10) / 10;
      p.openings = Math.round((p.openings / p.n) * 100) / 100;
      p.depth = Math.round((p.depth / p.n) * 10) / 10;
      p.curvedPct = Math.round((p.curvedPct / p.n) * 100);
      p.shapeTypes = Math.round((p.shapeTypes / p.n) * 10) / 10;
      p.dirs = Math.round((p.dirs / p.n) * 10) / 10;
      p.dominantPct = Math.round((p.dominantPct / p.n) * 100);
    }
    return r;
  }
}

/** Plain-text summary of a report (console and debug panel). */
export function formatReport(r: BatchReport): string {
  const list = (a: unknown[], max = 12) => (a.length ? `${a.slice(0, max).map((x) => (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ')}${a.length > max ? ` …(+${a.length - max})` : ''}` : 'none');
  const dist = (o: Record<string, number>) =>
    Object.entries(o)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}:${v}`)
      .join(' ');
  return [
    `Levels ${r.range[0]}-${r.range[1]} (${r.count})`,
    `unsolvable: ${list(r.unsolvable)}`,
    `fallbacks: ${list(r.fallbacks)}`,
    `duplicates: ${list(r.duplicates)}`,
    `spikes: ${list(r.spikes.map((s) => `${s.level}(${s.score} vs ${s.recent})`))}`,
    `too easy: ${r.tooEasy.length}${r.tooEasy.length ? ` e.g. ${list(r.tooEasy.map((t) => `${t.level}: ${t.why}`), 5)}` : ''}`,
    `gen ms: avg ${r.ms.avg.toFixed(1)}, worst ${r.ms.worst.toFixed(1)} (L${r.ms.worstLevel}), total ${(r.ms.total / 1000).toFixed(1)}s`,
    `planned: ${dist(r.plannedStructures)} (trait present in ${Math.round(r.structureMet * 100)}%)`,
    `observed: ${dist(r.observedStructures)}`,
    `openings at start: ${dist(r.openings)}`,
    `shape/direction rule failures: ${list(r.invalid.map((x) => `${x.level}(${x.issues})`), 8)}`,
    `all-straight levels: ${list(r.allStraight)}`,
    `special mechanics: classic ${r.mechanics.classic}, ${dist(r.mechanics.levels)}; elements: double-headed ${r.mechanics.double} (trap ends ${r.mechanics.trapEnds}), rubbers ${r.mechanics.rubber}, taped pairs ${r.mechanics.tape} (linked ${r.mechanics.linkedTapes})`,
    `mechanic errors: ${list(r.mechanicErrors)}`,
    `planned but not placeable: ${list(r.mechanicNotes, 6)}`,
    `shape mix: ${dist(r.shapeMix)}`,
    `neighbours sharing (of ${r.repeats.pairs}): size ${r.repeats.size}, lead shape ${r.repeats.leadShape}, lead direction ${r.repeats.leadDir}, structure ${r.repeats.structure}`,
    `same lead shape 3+ in a row: ${list(r.shapeStreaks.map((s) => `${s.from}-${s.to} ${s.shape}`), 8)}`,
    ...Object.entries(r.profiles).map(
      ([k, p]) => `${k.padEnd(8)} n=${p.n} score=${p.score} openings=${p.openings} depth=${p.depth} curved=${p.curvedPct}% shapes=${p.shapeTypes} dirs=${p.dirs} dominant=${p.dominantPct}%`,
    ),
  ].join('\n');
}
