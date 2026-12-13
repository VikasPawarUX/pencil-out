// Adapted from tool/review_scene.ts for mutable boards.
import * as THREE from '@three';
import { SceneManager } from '@original/render/sceneManager';
import { CameraController } from '@original/render/cameraController';
import { CreatureView, cellToWorld } from '@original/render/creatureView';
import { Centerline, CREATURE } from '@original/render/creatureGeometry';
import { BoardRenderer } from '@original/render/boardRenderer';
import { RubberView, RubberBumpAnim, TapeView } from '@original/render/specialViews';
import { PencilHoleView } from '@original/render/pencilHoles';
import { WoodBlockView } from '../wood_block';

const el = (id) => document.getElementById(id);
const canvas = el('board');
const overlay = el('overlay');
const ink = overlay.getContext('2d');
const scene = new SceneManager(canvas);
scene.scene.background = null;
const root = new THREE.Group();
root.rotation.y = 0.035;
scene.scene.add(root);
const camera = new CameraController().camera;
const board = new BoardRenderer();
const width = 1080;
scene.renderer.setDrawingBufferSize(width, width, 1);
overlay.width = overlay.height = width;
const palette = ['garden', 'desert', 'lavender', 'snow', 'autumn', 'tropical', 'underwater'];
const views = new Map(),
  rubbers = new Map(),
  portals = [],
  tapes = [];
let level,
  span,
  busy = false;
const point = (c) => cellToWorld(c.x, c.y, level.width, level.height);
const coord = (s) => ({ x: +s.split(',')[0], y: +s.split(',')[1] });
const dots = (c) => {
  const v = point(c);
  const p = new THREE.Vector3(v.x, 0.23, v.z).applyQuaternion(root.quaternion).project(camera);
  return [((p.x + 1) * width) / 2, ((1 - p.y) * width) / 2];
};
function draw() {
  scene.render(camera);
  ink.clearRect(0, 0, width, width);
  for (const r of level.bounces) {
    if (busy) continue;
    const [x, y] = dots(r);
    const d = (width / span) * 0.22;
    const rise = r.orientation === '/' ? -d : d;
    ink.lineCap = 'round';
    for (const [color, w] of [
      ['#fffdf0', 0.11],
      ['#643d32', 0.063],
    ]) {
      ink.strokeStyle = color;
      ink.lineWidth = (width / span) * w;
      ink.beginPath();
      ink.moveTo(x - d, y - rise);
      ink.lineTo(x + d, y + rise);
      ink.stroke();
    }
  }
  if (!busy) window.decorate?.(ink, dots, width / span);
}
function load(data) {
  level = data;
  const index = Math.floor((data.level - 1) / 10);
  for (const v of [...views.values(), ...rubbers.values(), ...portals, ...tapes]) v.dispose();
  views.clear();
  rubbers.clear();
  portals.length = tapes.length = 0;
  board.clear();
  root.clear();
  const { width: w, height: h } = level;
  board.build(w, h, palette[index % palette.length], level.boardMask);
  root.add(board.group);
  span = Math.max(w, h) + 1.95;
  camera.left = camera.bottom = -span / 2;
  camera.top = camera.right = span / 2;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  for (const a of level.arrows) {
    const v = new CreatureView(a, w, h);
    views.set(a.id, v);
    root.add(v.group);
    if (a.ghostFrom != null) v.setGhostOpacity(0.22);
  }
  for (const a of level.arrows)
    if (a.tape > a.id && views.has(a.tape)) {
      const tape = new TapeView(views.get(a.id), views.get(a.tape), w, h);
      tapes.push(tape);
      root.add(tape.mesh);
    }
  for (const r of [...level.woodBlocks, ...level.bounces]) {
    const v = r.orientation ? new RubberView({ ...r, w: 1, h: 1 }, w, h) : new WoodBlockView(r, w, h);
    rubbers.set(r.id, v);
    root.add(v.group);
  }
  for (const [i, hole] of level.holes.entries()) {
    const v = new PencilHoleView(hole, w, h, i);
    portals.push(v);
    root.add(v.group);
  }
  draw();
}
const capturing = location.hash === '#test';
const effects = new Map(
  Object.entries(window.studioSounds).map(([name, src]) => [name, new Audio(src)]),
);
let lastCue = -Infinity;
function cue(name) {
  const now = performance.now();
  if (capturing || !el('sound').checked || now - lastCue < 65) return;
  const sound = effects.get(name);
  if (!sound.paused) return;
  lastCue = now;
  sound.volume = 0.48;
  sound.currentTime = 0;
  sound.play().catch(() => {});
}
function animate(seconds, frame) {
  if (capturing) {
    for (let i = 0; i <= 20; i++) frame(i / 20);
    return Promise.resolve();
  }
  return new Promise((done) => {
    const start = performance.now();
    function tick(now) {
      const t = Math.max(0, Math.min(1, (now - start) / 1000 / seconds));
      frame(t);
      draw();
      if (t < 1) requestAnimationFrame(tick);
      else done();
    }
    requestAnimationFrame(tick);
  });
}
const vectors = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
async function slide(m, success) {
  const v = views.get(m.id);
  const cells = [...v.def.cells];
  const reverse = m.tip === 'tail';
  if (reverse) cells.reverse();
  const old = v.line.sample;
  const faces = [
    [v.face, v.body.headCenterU],
    [v.tailFace, v.body.tailCenterU],
  ]
    .filter(([f]) => f)
    .map(([face, u]) => {
      const initial = old.call(v.line, u, {});
      return { face, u, angle: Math.atan2(initial.tz, initial.tx) };
    });
  const rest = v.bodyRoot.position.y;
  const path = m.path.map(coord);
  const stop = success ? path.length : (m.collisionIndex ?? m.freeSteps);
  const ends = [...m.portals.filter((i) => i <= stop), stop];
  let direction = m.direction,
    offset = 0;
  const impacts = [];
  const legs = [];
  const speed = 12;
  let clock = 0;
  const tail = reverse || v.def.double ? CREATURE.noseExt : CREATURE.tailExt;
  for (const [index, end] of ends.entries()) {
    const portal = index < ends.length - 1;
    let points = cells.map(point);
    if (index) {
      const exit = point(path[offset - 1]);
      const [x, z] = vectors[direction];
      points = [{ x: exit.x - x * v.body.length, z: exit.z - z * v.body.length }, exit];
    }
    const initial = new Centerline(points, tail).sHead;
    const cues = [];
    for (let i = offset; i < end; i++) {
      points.push(point(path[i]));
      const turn = m.turns.find((t) => t[0] === i + 1);
      if (turn) {
        cues.push({
          at: new Centerline(points, tail).sHead - initial - 0.4,
          id: turn[1],
          direction,
          played: false,
        });
        direction = turn[2];
      }
    }
    const [dx, dz] = vectors[direction],
      last = points.at(-1);
    points.push({ x: last.x + dx * 6, z: last.z + dz * 6 });
    const line = new Centerline(points, tail);
    const length = line.sHead - 6 - initial + (portal ? 0 : success ? v.body.length + 1.3 : 0.18);
    const until = clock + length / speed;
    legs.push({ start: clock, until, length, line, initial, cues, portal, index });
    clock = until + (portal ? 0.13 : 0);
    offset = end + 1;
  }
  let previous = 0;
  const duration = success ? clock : clock * 2 + 0.09;
  await animate(duration, (t) => {
    const time = duration * t;
    for (const leg of legs) {
      if (leg.portal && previous < leg.until && time >= leg.until) cue('portal-in');
      if (leg.index && previous < leg.start && time >= leg.start) cue('portal-out');
    }
    if (!success && previous < clock && time >= clock) cue('bump-0');
    const now = success ? time : Math.min(time, clock, duration - time);
    const { start, until, length, line, initial, cues, portal, index } = legs.findLast(
      (l) => now >= l.start,
    );
    const d = Math.min(length, (now - start) * speed);
    for (const event of cues)
      if (!event.played && d >= event.at && time <= clock) {
        event.played = true;
        cue('wobble');
        impacts.push(new RubberBumpAnim(rubbers.get(event.id), ...vectors[event.direction]));
      }
    for (const impact of impacts) impact.update(time - previous);
    previous = time;
    const shrink =
      (index ? Math.min(1, d / v.body.length) : 1) *
      (portal ? 1 - Math.min(1, Math.max(0, (now - until) / 0.13)) ** 2 : 1);
    v.line.sample = (u, out) => {
      const arc = reverse ? v.body.length - u : u;
      line.sample(initial + d + (arc - v.line.sHead) * shrink, out);
      if (reverse) {
        out.tx *= -1;
        out.tz *= -1;
      }
      return out;
    };
    v.bodyRoot.scale.y = v.barrelHeight * shrink;
    v.group.visible = shrink > 0.03;
    v.setOffset(0);
    for (const { face, u, angle } of faces) {
      const tangent = v.line.sample(u, {});
      face.rotation.y = angle - Math.atan2(tangent.tz, tangent.tx);
    }
    const lift = cues.reduce(
      (h, c) => Math.max(h, Math.min(1, (d - c.at + 0.6) * 1.5, (c.at + v.body.length + 0.8 - d) * 1.5)),
      0,
    );
    v.bodyRoot.position.y = rest + 0.24 * lift;
    for (const tape of tapes) tape.update();
  });
  for (const impact of impacts) impact.cancel();
  v.bodyRoot.position.y = rest;
  v.bodyRoot.scale.y = v.barrelHeight;
  for (const { face } of faces) face.rotation.y = 0;
  v.line.sample = old;
  v.setOffset(0);
  v.group.visible = !success;
}
async function play(e) {
  busy = true;
  const limit = Math.min(...e.members.filter((m) => m.reason).map((m) => m.freeSteps));
  const success = e.outcome === 'escaped';
  await Promise.all(
    e.members.map((m) =>
      slide(
        success
          ? m
          : { ...m, freeSteps: limit, collisionIndex: e.members.length > 1 ? limit : m.collisionIndex },
        success,
      ),
    ),
  );
  if (success) {
    for (const tape of tapes)
      if (e.members.some((m) => m.id === tape.a.def.id)) tape.mesh.visible = false;
    for (const i of e.closed) portals[i].setClosed(true).update(0.4);
    if (e.wake.length)
      await animate(0.35, (t) => {
        for (const id of e.wake) views.get(id).setGhostOpacity(1 - 0.8 * (1 - t) ** 2);
      });
  }
  busy = false;
  draw();
}
window.sceneAPI = { load, play, draw, dots };
