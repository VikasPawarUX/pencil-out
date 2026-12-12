import * as THREE from 'three';
import { solve } from '../core/solver';
import { generateLevel, levelFingerprint, planFor } from '../core/generator';
import { blockerGraph } from '../core/analysis';
import { mechanicSwitches, mechanicsFor } from '../core/mechanics';
import type { Mechanic } from '../core/types';
import { starsFor } from '../game/rating';
import { LEVEL_COUNT } from '../config';
import { BatchValidator, formatReport } from './batchValidate';
import golden from '../../tests/golden.json';
import type { GameManager } from '../game/gameManager';
import { TILE_TOP } from '../render/boardRenderer';
import { cellToWorld } from '../render/creatureView';
import { tipRay } from '../core/moves';
import { mazePlaytestBoard } from './mazePlaytest';

/**
 * Developer tools: jump to any level, inspect blocking dependencies, auto-solve.
 * Only imported behind `import.meta.env.DEV`, so it is stripped from production.
 */
export function installDebug(game: GameManager, maze = false, interactions = false): void {
  const panel = document.createElement('div');
  panel.style.cssText =
    'position:fixed;left:8px;bottom:8px;z-index:50;background:rgba(20,20,30,.85);color:#fff;font:11px/1.35 ui-monospace,monospace;padding:8px;border-radius:10px;max-width:340px;max-height:80vh;overflow:auto;pointer-events:auto';
  panel.innerHTML = `
    <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap">
      <b>DEBUG</b>
      <input id="dbg-level" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="Level" title="Type a level number, then Enter or Go" style="width:64px">
      <button id="dbg-go">Go</button>
      <button id="dbg-deps" title="Blocking dependencies">Deps</button><button id="dbg-free" title="Highlight available moves">Free</button>
      <button id="dbg-solve">Solve</button><button id="dbg-min" title="Collapse">–</button><button id="dbg-hide">×</button>
    </div>
    ${maze ? `<div style="display:flex;gap:4px;margin-top:4px;flex-wrap:wrap">
      <label>Overlay <select id="dbg-maze-overlay">
        <option value="">None</option><option value="paths">Paths</option><option value="rays">Sightlines</option>
        <option value="blockers">Blockers</option><option value="dependents">Dependents</option>
        <option value="chain">Critical chain</option><option value="keystone">Keystone</option>
        <option value="order">Solution order</option><option value="mask">Silhouette mask</option>
      </select></label>
      <label>Pencil <input id="dbg-maze-id" type="number" min="0" value="0" style="width:42px"></label>
      <button id="dbg-maze-export">Export</button>
    </div>` : ''}
    ${maze || interactions ? '' : `
    <div style="display:flex;gap:6px;align-items:center;margin-top:4px" title="Turn a mechanic off to regenerate levels without it (dev only)">
      <span>Mechanics:</span>
      <label><input id="dbg-m-double" type="checkbox" checked> double</label>
      <label><input id="dbg-m-rubber" type="checkbox" checked> rubber</label>
      <label><input id="dbg-m-tape" type="checkbox" checked> tape</label>
    </div>
    `}
    <div id="dbg-info" style="margin-top:4px;white-space:pre-wrap"></div>
    <div style="display:${maze || interactions ? 'none' : 'flex'};gap:4px;align-items:center;margin-top:4px">
      <span>Batch 1–</span><input id="dbg-batch-n" type="number" min="10" max="${LEVEL_COUNT}" value="${LEVEL_COUNT}" style="width:64px"><button id="dbg-batch">Validate</button>
    </div>
    <pre id="dbg-batch-out" style="margin:4px 0 0;white-space:pre-wrap;font:inherit;display:none"></pre>`;
  document.body.appendChild(panel);
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());
  const $ = (id: string) => panel.querySelector(`#${id}`) as HTMLElement;
  const input = $('dbg-level') as HTMLInputElement;
  const mazeOverlay = panel.querySelector<HTMLSelectElement>('#dbg-maze-overlay');
  const mazeId = panel.querySelector<HTMLInputElement>('#dbg-maze-id');

  let depsOn = false;
  let freeOn = false;
  let solving = false;
  const lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xff2255, depthTest: false }));
  lines.renderOrder = 999;
  game.root.add(lines);
  const labels: HTMLElement[] = [];

  const shapeList = (counts: Record<string, number>) =>
    Object.entries(counts)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ');

  const refresh = () => {
    const st = game.state;
    if (!st) return;
    const l = st.level;
    // Never overwrite the box while someone is typing a level number into it.
    if (document.activeElement !== input) input.value = String(game.level);
    const m = l.metrics;
    const live = [...st.arrows.values()];
    const liveRes = solve(l.width, l.height, live, st.rubbers, st.routeHoles);
    const sp = m.special;
    const liveMoves = st.freeMoves();
    const playTime = (game as unknown as { playTime: number }).playTime;
    const f1 = (v: number) => v.toFixed(1);
    const timing =
      `stars now ${starsFor(st.hearts)} (hearts left; no time goal)  play time ${f1(playTime)}s (shown on the win card, not rated)${st.won ? ' (completed)' : ''}\n` +
      `required moves ${m.arrowCount - (sp?.tape ?? 0)}  avg choices ${m.avgAvailable.toFixed(2)}\n`;
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const plan = l.level > 0 ? planFor(l.level) : null;
    const d = maze ? mazePlaytestBoard(l.level)?.diagnostics : undefined;
    $('dbg-info').textContent =
      `L${l.level}  gen v${l.generatorVersion}  seed ${l.seed}  fp ${levelFingerprint(l)}\n` +
      (l.idea ? `curated: ${l.idea}${l.oneUseHoles ? '  (holes: one use, both ways)' : ''}${st.stuck ? '  STUCK' : `  safe now ${st.safeMoves().length}`}\n` : '') +
      `difficulty ${l.profile}${plan?.breather ? ' (breather)' : ''}  tier ${l.tier}\n` +
      `structure ${l.plannedStructure} → ${m.structure}\n` +
      `grid ${l.width}x${l.height}  pencils ${m.arrowCount}  occupancy ${pct(m.occupancy)}\n` +
      `openings ${m.initialFree} (${pct(m.initialFreePct)})  depth ${m.depth}  waves ${m.waves}\n` +
      `avg moves ${m.avgAvailable.toFixed(2)}  forced ${m.forcedMoves} (${pct(m.forcedShare)})\n` +
      `multi-deps ${m.multiDeps}  max unlock ${m.maxUnlock}  bottleneck ${pct(m.bottleneckShare)}\n` +
      `bends ${m.totalBends}  avg len ${m.avgLength.toFixed(1)}  dirs ${m.dirVariety}\n` +
      `straight ${m.composition.straight}  curved ${m.composition.curved} (${pct(m.composition.curvedPct)})  shapes ${m.composition.shapeTypes}: ${shapeList(m.composition.shapeCounts)}\n` +
      `dirs ↑${m.composition.dirCounts[0]} →${m.composition.dirCounts[1]} ↓${m.composition.dirCounts[2]} ←${m.composition.dirCounts[3]}  dominant ${pct(m.composition.dominantDirPct)}\n` +
      `diversity: shape ${Math.round(m.composition.shapeDiversity)}  direction ${Math.round(m.composition.dirDiversity)}${plan ? `  focus ${plan.focusShape} ${'↑→↓←'[plan.focusDir]}` : ''}\n` +
      `validation ${l.validation === undefined ? '— (pre-v3 level)' : l.validation.length ? `FAIL: ${l.validation.join(', ')}` : 'pass'}\n` +
      `special: ${l.mechanics?.join('+') ?? 'none'}${l.level > 0 ? `  (plan: ${mechanicsFor(l.level, l.generatorVersion).join('+') || 'classic'})` : ''}${l.mechanicNotes ? `  NOTE ${l.mechanicNotes.join(', ')}` : ''}\n` +
      `regular ${sp.regular}  double-headed ${sp.double}  rubbers ${sp.rubber}  taped groups ${sp.tape}\n` +
      `escape moves: start ${sp.initialMoves}  now ${liveMoves.length} (${liveMoves.map((mv) => (st.arrows.get(mv.id)?.double ? `${mv.id}${mv.end ? '◂' : '▸'}` : String(mv.id))).join(' ')})\n` +
      `trap ends ${sp.trapEnds}  blocking rubbers ${sp.blockingRubbers}  linked tapes ${sp.linkedTapes}\n` +
      `score ${m.score.toFixed(1)}\n` +
      timing +
      `attempts ${l.attempts} (kept #${l.attempt})${l.fallback ? ' FALLBACK' : ''}  solvable ${liveRes.solvable ? 'yes' : 'NO'}  now free ${liveRes.initialFree.length}\n` +
      `moves per step: ${m.stages.join(' ')}` +
      (d ? `\nmaze: ${d.focus} · ${d.mask} · ${pct(d.density)} filled\n` +
        `length ${f1(m.avgLength)} avg / ${d.maxLength} max  bends ${f1(d.meanBends)} avg / ${d.maxBends} max\n` +
        `structural ${f1(d.structural)}  visual ${f1(d.visual)}  scale ${f1(d.scale)}\n` +
        `inward ${pct(d.inward)}  distant blockers ${d.distant}  parallel edges ${d.parallel}\n` +
        `sampled choices ${f1(d.meanChoices)} avg / ${d.peakChoices} max  forced ${pct(d.forced)}\n` +
        `keystone ${d.keystone} holds ${d.keystoneReach}  bottlenecks ${d.bottlenecks}  clusters ${d.components}\n` +
        `reverse solution: ${d.reverseOrder.join(' → ')}\n` +
        `offline rejections: ${Object.entries(d.rejections).map(([why, n]) => `${why} ${n}`).join(' · ')}` : '');

    labels.forEach((el) => el.remove());
    labels.length = 0;
    const pos: number[] = [];
    const mode = mazeOverlay?.value;
    if (depsOn || freeOn || (d && mode)) {
      const res = liveRes;
      const graph = blockerGraph(l.width, l.height, live, st.rubbers, st.routeHoles);
      const wave = new Map<number, number>();
      res.waves.forEach((w, i) => w.forEach((id) => wave.set(id, i + 1)));
      const selected = Number(mazeId?.value ?? 0);
      const chain = new Set<number>();
      if (d && mode === 'chain') {
        let id: number | undefined = d.depths.indexOf(Math.max(...d.depths));
        while (id !== undefined) {
          chain.add(id);
          const depth: number = d.depths[id];
          const blockers: number[] = graph.get(id) ?? [];
          id = blockers.find((blocker) => d.depths[blocker] === depth - 1);
        }
      }
      const segment = (from: { x: number; y: number }, to: { x: number; y: number }) => {
        const a = cellToWorld(from.x, from.y, l.width, l.height);
        const b = cellToWorld(to.x, to.y, l.width, l.height);
        pos.push(a.x, TILE_TOP + 0.45, a.z, b.x, TILE_TOP + 0.45, b.z);
      };
      if (d && mode === 'mask') d.maskRows.forEach((row, y) => Array.from(row).forEach((cell, x) => {
        if (cell === '#') segment({ x: x - 0.2, y }, { x: x + 0.2, y });
      }));
      for (const a of live) {
        const free = res.initialFree.includes(a.id);
        const h = a.cells[a.cells.length - 1];
        if (mode === 'paths') a.cells.slice(1).forEach((cell, i) => segment(a.cells[i], cell));
        if (mode === 'rays' && a.id === selected) {
          const ray = tipRay(l.width, l.height, a, 0);
          if (ray.length) segment(h, ray[ray.length - 1]);
        }
        const hw = cellToWorld(h.x, h.y, l.width, l.height);
        const dependencies = graph.get(a.id) ?? [];
        for (const b of dependencies) {
          if (!depsOn && !(mode === 'blockers' && a.id === selected) &&
              !(mode === 'dependents' && b === selected) && !(mode === 'chain' && chain.has(a.id) && chain.has(b)) &&
              !(mode === 'keystone' && b === d?.keystone)) continue;
          const bd = st.arrows.get(b);
          if (!bd) continue;
          const bc = bd.cells[Math.floor(bd.cells.length / 2)];
          const bw = cellToWorld(bc.x, bc.y, l.width, l.height);
          pos.push(hw.x, TILE_TOP + 0.5, hw.z, bw.x, TILE_TOP + 0.5, bw.z);
        }
        const diagnostic = mode === 'order' && d ? String(d.reverseOrder.indexOf(a.id) + 1)
          : mode === 'keystone' && a.id === d?.keystone ? 'KEY'
          : mode === 'chain' && chain.has(a.id) ? String(d!.depths[a.id] + 1)
          : mode === 'blockers' && (graph.get(selected) ?? []).includes(a.id) ? 'BLOCKER'
          : mode === 'dependents' && dependencies.includes(selected) ? 'DEPENDENT'
          : mode === 'rays' && a.id === selected ? String(a.id) : null;
        if (!depsOn && !(freeOn && free) && !diagnostic) continue;
        const v = game.views.get(a.id);
        if (!v) continue;
        const p = game.cam.project(game.root.localToWorld(v.midpoint(new THREE.Vector3())));
        const el = document.createElement('div');
        const waits = graph.get(a.id) ?? [];
        el.textContent = diagnostic ?? (free ? (depsOn ? `${a.id} FREE` : 'FREE') : `${a.id}·w${wave.get(a.id) ?? '?'} ←${waits.join(',')}`);
        el.style.cssText = `position:fixed;left:${p.x}px;top:${p.y}px;transform:translate(-50%,-50%);z-index:49;pointer-events:none;font:bold 11px ui-monospace,monospace;color:#fff;background:${free ? '#1a9d3a' : '#c0263f'};padding:1px 4px;border-radius:6px;${free ? 'box-shadow:0 0 0 3px rgba(26,157,58,.45)' : ''}`;
        document.body.appendChild(el);
        labels.push(el);
      }
    }
    lines.geometry.dispose();
    lines.geometry = new THREE.BufferGeometry();
    lines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    lines.visible = depsOn || !!mode;
    (game as unknown as { needsRender: boolean }).needsRender = true;
  };

  const solveStep = () => {
    if (!solving) return;
    const st = game.state;
    if (!st || st.won || game.phase === 'complete') {
      solving = false;
      return;
    }
    if (game.phase === 'playing') {
      const mv = game.findHintMove();
      if (mv) game.handleTap(mv.id, undefined, mv.end);
    }
    setTimeout(solveStep, 260);
  };

  const go = () => {
    const n = parseInt(input.value.replace(/\D/g, ''), 10);
    if (n > 0) game.jumpTo(n);
    input.blur();
  };
  $('dbg-go').onclick = go;
  for (const m of maze || interactions ? [] : ['double', 'rubber', 'tape'] as Mechanic[]) {
    const box = $(`dbg-m-${m}`) as HTMLInputElement;
    box.onchange = () => {
      mechanicSwitches[m] = box.checked;
      game.regenerate();
    };
  }
  mazeOverlay?.addEventListener('change', refresh);
  mazeId?.addEventListener('input', refresh);
  panel.querySelector('#dbg-maze-export')?.addEventListener('click', () => {
    const board = mazePlaytestBoard(game.level);
    if (!board) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(board, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `pencil-out-maze-${game.level}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  input.addEventListener('focus', () => input.select());
  input.addEventListener('input', () => {
    input.value = input.value.replace(/\D/g, '');
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') go();
    if (e.key === 'Escape') input.blur();
  });
  $('dbg-deps').onclick = () => {
    depsOn = !depsOn;
    refresh();
  };
  $('dbg-free').onclick = () => {
    freeOn = !freeOn;
    refresh();
  };
  $('dbg-min').onclick = () => {
    const info = $('dbg-info');
    info.style.display = info.style.display === 'none' ? '' : 'none';
  };
  // Batch validation in small chunks so the page stays responsive.
  let batchRunning = false;
  $('dbg-batch').onclick = () => {
    if (batchRunning) return;
    batchRunning = true;
    const to = Math.min(LEVEL_COUNT, Math.max(10, Number(($('dbg-batch-n') as HTMLInputElement).value) || LEVEL_COUNT));
    const out = $('dbg-batch-out');
    out.style.display = '';
    const v = new BatchValidator();
    let next = 1;
    const step = () => {
      const t0 = performance.now();
      while (next <= to && performance.now() - t0 < 30) v.add(next++);
      out.textContent = `validating… ${next - 1}/${to}`;
      if (next <= to) {
        setTimeout(step, 0);
        return;
      }
      const report = v.report();
      out.textContent = formatReport(report);
      console.info('[batch validate]', report);
      (window as unknown as { batchReport: unknown }).batchReport = report;
      batchRunning = false;
    };
    step();
  };
  $('dbg-solve').onclick = () => {
    solving = !solving;
    solveStep();
  };
  const navigate = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === 'n') game.jumpTo(game.level + 1);
    if (e.key === 'b') game.jumpTo(game.level - 1);
  };
  window.addEventListener('keydown', navigate);
  const refreshTimer = setInterval(refresh, 400);
  $('dbg-hide').onclick = () => {
    solving = false;
    clearInterval(refreshTimer);
    window.removeEventListener('keydown', navigate);
    for (const label of labels) label.remove();
    lines.removeFromParent();
    lines.geometry.dispose();
    lines.material.dispose();
    panel.remove();
  };

  if (maze || interactions) return;
  // Cross-engine determinism check: this browser must reproduce the fingerprints
  // that Node recorded in tests/golden.json.
  // Runs a few levels per tick so the page stays responsive.
  const fps = (golden as { fingerprints: string[] }).fingerprints;
  const bad: number[] = [];
  let next = 1;
  const step = () => {
    for (const end = Math.min(LEVEL_COUNT, next + 4); next <= end; next++) if (levelFingerprint(generateLevel(next)) !== fps[next - 1]) bad.push(next);
    if (next <= LEVEL_COUNT) {
      setTimeout(step, 0);
      return;
    }
    const msg = bad.length ? `[determinism] MISMATCH at levels ${bad.join(',')}` : `[determinism] levels 1-${LEVEL_COUNT} match golden fingerprints`;
    console[bad.length ? 'error' : 'info'](msg);
    (window as unknown as { determinism: string }).determinism = msg;
  };
  setTimeout(step, 1500);
  (window as unknown as { game: GameManager }).game = game;
}
