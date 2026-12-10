import * as THREE from 'three';
import { solve } from '../core/solver';
import { generateLevel, levelFingerprint, planFor } from '../core/generator';
import { blockerGraph } from '../core/analysis';
import { mechanicSwitches, mechanicsFor } from '../core/mechanics';
import type { Mechanic } from '../core/types';
import { formatTime, targetBreakdown, targetTimeFor } from '../game/rating';
import { TARGET_TIME } from '../config';
import { BatchValidator, formatReport } from './batchValidate';
import golden from '../../tests/golden.json';
import type { GameManager } from '../game/gameManager';
import { TILE_TOP } from '../render/boardRenderer';
import { cellToWorld } from '../render/creatureView';

/**
 * Developer tools: jump to any level, inspect blocking dependencies, auto-solve.
 * Only imported behind `import.meta.env.DEV`, so it is stripped from production.
 */
export function installDebug(game: GameManager): void {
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
    <div style="display:flex;gap:6px;align-items:center;margin-top:4px" title="Turn a mechanic off to regenerate levels without it (dev only)">
      <span>Mechanics:</span>
      <label><input id="dbg-m-double" type="checkbox" checked> double</label>
      <label><input id="dbg-m-rubber" type="checkbox" checked> rubber</label>
      <label><input id="dbg-m-tape" type="checkbox" checked> tape</label>
    </div>
    <div id="dbg-info" style="margin-top:4px;white-space:pre-wrap"></div>
    <div style="display:flex;gap:4px;align-items:center;margin-top:4px">
      <span>Batch 1–</span><input id="dbg-batch-n" type="number" min="10" value="1000" style="width:64px"><button id="dbg-batch">Validate</button>
    </div>
    <pre id="dbg-batch-out" style="margin:4px 0 0;white-space:pre-wrap;font:inherit;display:none"></pre>`;
  document.body.appendChild(panel);
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());
  const $ = (id: string) => panel.querySelector(`#${id}`) as HTMLElement;
  const input = $('dbg-level') as HTMLInputElement;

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
    const liveRes = solve(l.width, l.height, live, st.rubbers);
    const sp = m.special;
    const liveMoves = st.freeMoves();
    const target = targetTimeFor(l);
    const tb = targetBreakdown(m);
    const playTime = (game as unknown as { playTime: number }).playTime;
    const f1 = (v: number) => v.toFixed(1);
    const timing =
      `target ${target === null ? '— (tutorial: no time goal)' : `${target}s`}  time ${f1(playTime)}s${st.won ? ' (completed)' : ''}${target !== null ? (playTime > target ? '  OVER' : `  ${formatTime(Math.max(0, target - playTime))} left`) : ''}\n` +
      `required moves ${tb.requiredMoves}  avg choices ${m.avgAvailable.toFixed(2)}\n` +
      `target = base ${f1(tb.base)} + moves ${tb.requiredMoves}×${TARGET_TIME.perMove}=${f1(tb.moves)} + forced ${f1(tb.forced)} + dependency ${f1(tb.dependency)}\n` +
      `  + openings ${f1(tb.openings)} + special ${f1(tb.special)} + animation ${f1(tb.animation)} = ${f1(tb.raw)} → ${tb.target}s\n`;
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const plan = l.level > 0 ? planFor(l.level) : null;
    $('dbg-info').textContent =
      `L${l.level}  gen v${l.generatorVersion}  seed ${l.seed}  fp ${levelFingerprint(l)}\n` +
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
      `moves per step: ${m.stages.join(' ')}`;

    labels.forEach((el) => el.remove());
    labels.length = 0;
    const pos: number[] = [];
    if (depsOn || freeOn) {
      const res = liveRes;
      const graph = blockerGraph(l.width, l.height, live, st.rubbers);
      const wave = new Map<number, number>();
      res.waves.forEach((w, i) => w.forEach((id) => wave.set(id, i + 1)));
      for (const a of live) {
        const free = res.initialFree.includes(a.id);
        if (!depsOn && !free) continue;
        const h = a.cells[a.cells.length - 1];
        const hw = cellToWorld(h.x, h.y, l.width, l.height);
        for (const b of depsOn ? graph.get(a.id) ?? [] : []) {
          const bd = st.arrows.get(b);
          if (!bd) continue;
          const bc = bd.cells[Math.floor(bd.cells.length / 2)];
          const bw = cellToWorld(bc.x, bc.y, l.width, l.height);
          pos.push(hw.x, TILE_TOP + 0.5, hw.z, bw.x, TILE_TOP + 0.5, bw.z);
        }
        const v = game.views.get(a.id);
        if (!v) continue;
        const p = game.cam.project(game.root.localToWorld(v.midpoint(new THREE.Vector3())));
        const el = document.createElement('div');
        const waits = graph.get(a.id) ?? [];
        el.textContent = free ? (depsOn ? `${a.id} FREE` : 'FREE') : `${a.id}·w${wave.get(a.id) ?? '?'} ←${waits.join(',')}`;
        el.style.cssText = `position:fixed;left:${p.x}px;top:${p.y}px;transform:translate(-50%,-50%);z-index:49;pointer-events:none;font:bold 11px ui-monospace,monospace;color:#fff;background:${free ? '#1a9d3a' : '#c0263f'};padding:1px 4px;border-radius:6px;${free ? 'box-shadow:0 0 0 3px rgba(26,157,58,.45)' : ''}`;
        document.body.appendChild(el);
        labels.push(el);
      }
    }
    lines.geometry.dispose();
    lines.geometry = new THREE.BufferGeometry();
    lines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    lines.visible = depsOn;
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
  for (const m of ['double', 'rubber', 'tape'] as Mechanic[]) {
    const box = $(`dbg-m-${m}`) as HTMLInputElement;
    box.onchange = () => {
      mechanicSwitches[m] = box.checked;
      game.regenerate();
    };
  }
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
    const to = Math.max(10, Number(($('dbg-batch-n') as HTMLInputElement).value) || 1000);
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
  $('dbg-hide').onclick = () => panel.remove();
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === 'n') game.jumpTo(game.level + 1);
    if (e.key === 'b') game.jumpTo(game.level - 1);
  });
  setInterval(refresh, 400);

  // Cross-engine determinism check: this browser must reproduce the fingerprints
  // that Node recorded in tests/golden.json.
  // Runs a few levels per tick so the page stays responsive.
  const fps = (golden as { fingerprints: string[] }).fingerprints;
  const bad: number[] = [];
  let next = 1;
  const step = () => {
    for (const end = Math.min(150, next + 4); next <= end; next++) if (levelFingerprint(generateLevel(next)) !== fps[next - 1]) bad.push(next);
    if (next <= 150) {
      setTimeout(step, 0);
      return;
    }
    const msg = bad.length ? `[determinism] MISMATCH at levels ${bad.join(',')}` : '[determinism] levels 1-150 match golden fingerprints';
    console[bad.length ? 'error' : 'info'](msg);
    (window as unknown as { determinism: string }).determinism = msg;
  };
  setTimeout(step, 1500);
  (window as unknown as { game: GameManager }).game = game;
}
