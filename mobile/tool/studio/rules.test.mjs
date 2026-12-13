import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read = (p) => readFileSync(p, 'utf8');
const levels = JSON.parse(read('assets/original/curatedLevels.json'));
const context = vm.createContext({ structuredClone, console });
context.self = context;
for (const file of ['build/studio/engine.js', 'tool/studio/shared.js', 'tool/studio/worker.js'])
  vm.runInContext(read(file), context);
const check = (board, plan) => JSON.parse(context.studioEngine(JSON.stringify({ board, plan })));
for (const b of levels) {
  const r = check(b);
  const short = b.arrows.filter((a) => a.double && a.cells.length < 3);
  if (short.length) {
    assert.deepEqual(
      r.errors,
      short.map((a) => 'Straight double-headed pencil ' + a.id + ' needs at least 3 cells'),
    );
    continue;
  }
  assert.deepEqual(r.errors, []);
  assert(check(b, r.frames.map((f) => f.hint).filter(Boolean)).ok);
}
const base = {
  level: 1,
  width: 10,
  height: 10,
  arrows: [],
  holes: [],
  woodBlocks: [],
  bounces: [],
};
const settings = {
  base,
  auto: true,
  density: 0.5,
  quantities: [8, 2, 1, 2, 1, 2, 2],
  min: 2,
  max: 4,

  difficulty: 2,
  shape: 'Rectangle',
};
const make = (s, seed = 101) => structuredClone(context.candidate(s, seed).b);
const bends = (b) =>
  b.arrows.filter(
    (a) => new Set(a.cells.map((c) => c.x)).size > 1 && new Set(a.cells.map((c) => c.y)).size > 1,
  ).length;
const b = make(settings);
assert.equal(bends(b), 8);
assert.equal(
  bends({ arrows: b.arrows.filter((p) => !p.double && p.tape == null && p.ghostMark == null) }),
  4,
);
assert.deepEqual(b, make(settings));
assert.deepEqual(Array.from(context.counts(b)), [8, 2, 1, 2, 1, 2, 2]);
assert.deepEqual(check(b).errors, []);
for (const shape of ['Rectangle', 'Cross', 'Stairs', 'L', 'U', 'T', 'Auto']) {
  const s = { ...settings, shape, auto: false, quantities: [5, 0, 0, 0, 0, 0, 0] };
  const x = make(s);
  assert([2, 3].includes(bends(x)));
  assert.deepEqual(Array.from(context.counts(x)), [5, 0, 0, 0, 0, 0, 0]);
  const fixed = { ...x, arrows: x.arrows.slice(0, 1) };
  const y = make({ ...s, base: fixed, keep: true });
  assert.deepEqual(y.arrows[0], fixed.arrows[0]);
  assert.deepEqual(y.boardMask, x.boardMask);
}
assert.throws(
  () => make({ ...settings, auto: false, base: { ...base, width: 2, height: 2 } }),
  /Too few/,
);
console.log(
  'PASS 100 archived board checks, all six mechanics, shapes, deterministic generation, locks, impossible constraints',
);
const pencil = {
  id: 0,
  dir: 1,
  color: 0,
  cells: [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
  ],
};
const shortBoard = { ...base, arrows: [{ ...pencil, double: true }] };
assert.equal(check(shortBoard, ['0H']).ok, false);
assert.throws(() => make({ ...settings, base: shortBoard, keep: true }), /at least 3/);
assert.throws(() => make({ ...settings, max: 2 }), /at least 3/);
for (const seed of [11, 12, 13, 14]) {
  const doubles = make({ ...settings, quantities: [0, 4, 0, 0, 0, 0, 0] }, seed);
  assert.equal(doubles.arrows.length, 4);
  assert(doubles.arrows.every((a) => a.double && a.cells.length >= 3));
}
const portal = (x, y, u, v) => ({ entrance: { x, y }, exit: { x: u, y: v } });
const conflict = check({
  ...base,
  arrows: [pencil],
  holes: [portal(2, 0, 2, 1), portal(4, 1, 5, 3)],
});
assert.deepEqual(conflict.errors, []);
assert.deepEqual(conflict.frames[0].moves['0H'].members[0].portals, [1, 4]);
// Locked extras must not inherit a useful sibling's relevance.
const locked = {
  ...base,
  boardMask: Array(10).fill('#'.repeat(10)),
  arrows: [{ ...pencil, double: true, cells: [...pencil.cells, { x: 2, y: 0 }] }],
  woodBlocks: [{ id: 1000, x: 4, y: 0, w: 1, h: 1 }],
  holes: [portal(7, 7, 8, 8)],
};
const snapshot = structuredClone(locked);
assert.throws(
  () => make({ ...settings, base: locked, keep: true, quantities: [0, 1, 1, 1, 0, 0, 0] }),
  /generation budget.*Portal 1/,
);
assert.deepEqual(locked, snapshot);
assert.throws(() => make({ ...settings, quantities: [5, 1, 3, 0, 0, 0, 0] }), /generation budget/);
for (const quantities of [
  [6, 3, 3, 0, 0, 0, 0],
  [6, 0, 0, 0, 2, 0, 0],
  [6, 0, 0, 0, 0, 2, 0],
  [6, 0, 0, 0, 0, 0, 2],
]) {
  const generated = make({ ...settings, quantities });
  assert.deepEqual(Array.from(context.counts(generated)), quantities);
  assert.deepEqual(check(generated).errors, []);
}
console.log('PASS individual relevance, locked extras, exact quantities and budget refusal');
const chainSettings = {
  ...settings,
  auto: false,
  quantities: [5, 0, 0, 2, 0, 0, 0],
  rules: { min: 2, max: 2, required: true, mixed: false, multi: false },
};
const guidedDouble = make({ ...chainSettings, quantities: [0, 1, 1, 2, 0, 0, 0] });
assert(guidedDouble.arrows[0].double && guidedDouble.arrows[0].cells.length >= 3);
assert.deepEqual(check(guidedDouble).errors, []);
const chain = make(chainSettings);
assert(
  check(chain).frames.some((f) =>
    Object.values(f.moves).some(
      (m) => m.outcome === 'escaped' && m.members[0].portals.length === 2,
    ),
  ),
);
const single = make({
  ...chainSettings,
  rules: { ...chainSettings.rules, max: 1, required: false },
});
assert(
  check(single).frames.every((f) =>
    Object.values(f.moves).every((m) => m.members[0].portals.length <= 1),
  ),
);
assert(check({ ...base, arrows: [{ ...pencil, ghostFrom: 42, ghostMark: 1 }] }).errors.length);
assert(
  check({
    ...base,
    arrows: [
      { ...pencil, tape: 1 },
      {
        ...pencil,
        id: 1,
        tape: 0,
        cells: [
          { x: 0, y: 1 },
          { x: 1, y: 1 },
        ],
      },
    ],
    holes: [portal(3, 0, 4, 2)],
  }).errors.length,
);
console.log('PASS required and disabled chains, missing ghost and connected path guards');
const triple = make({
  ...chainSettings,
  quantities: [3, 0, 0, 3, 0, 0, 0],

  rules: { ...chainSettings.rules, min: 3, max: 3 },
});
assert(
  check(triple).frames.some((f) =>
    Object.values(f.moves).some(
      (m) => m.outcome === 'escaped' && m.members[0].portals.length === 3,
    ),
  ),
);
const dependent = make({ ...chainSettings, rules: { ...chainSettings.rules, dependency: true } });
assert(
  Object.values(check(dependent).frames[0].moves).some((e) =>
    e.members.some(
      (m) => m.portals.length && m.reason === 'pencil' && m.collisionIndex >= m.portals[0],
    ),
  ),
);
console.log('PASS three-pair escape and downstream dependency');

const constrained = (board, rules) =>
  JSON.parse(context.studioEngine(JSON.stringify({ board, rules, witness: ['0H'] }))).errors;
const exportBoard = JSON.parse(read('test/fixtures/Level_100.json'));
assert(constrained(exportBoard, chainSettings.rules).some((s) => s.includes('Portal and rubber')));
// A solo route remains a valid manual export. Generation additionally needs a dependency.
assert.deepEqual(check(exportBoard).errors, []);
assert.deepEqual(constrained(exportBoard, { ...chainSettings.rules, mixed: true }), [
  'No blocking or unlocking relationship',
]);
const doubleTurn = {
  ...base,
  arrows: [pencil],
  bounces: [
    { id: 1000, x: 2, y: 0, orientation: '\\' },
    { id: 1001, x: 2, y: 3, orientation: '\\' },
  ],
};
assert.deepEqual(check(doubleTurn).errors, []);
assert(
  constrained(doubleTurn, { ...chainSettings.rules, required: false }).includes(
    'Multiple rubber turns',
  ),
);
const loop = check({
  ...base,
  arrows: [
    {
      ...pencil,
      cells: [
        { x: 1, y: 0 },
        { x: 2, y: 0 },
        { x: 3, y: 0 },
      ],
      double: true,
    },
  ],
  holes: [portal(4, 0, 0, 0)],
});
assert(loop.conflicts[0].cycle);
assert(loop.inspection.moves['0H'].members[0].cycle);
console.log('PASS mixed-route controls and loop diagnostics');
