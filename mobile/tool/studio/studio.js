const $ = (id) => document.getElementById(id),
  val = (id) => $(id).value,
  num = (id) => +val(id),
  on = (id) => $(id).checked;
const clone = structuredClone,
  names = ['Regular', 'Double', 'Wood', 'Portal', 'Connected', 'Ghost', 'Rubber'];
const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const colors = ['#3A8FF2', '#FBC935', '#F68BAB', '#7FD24B', '#9A5FE0', '#F5923C', '#47D3EF', '#EE4A4C'];
const buttons = (parent, items) => {
  for (const [title, fn] of Object.entries(items)) {
    const b = document.createElement('button');
    b.textContent = title;
    b.onclick = fn;
    parent.append(b);
  }
};
const click = (id, f) => ($(id).onclick = f),
  msg = (s) => ($('message').textContent = s);
const libraryKey = 'pencil-out-studio-v1';
let records = JSON.parse(localStorage.getItem(libraryKey) || '[]'),
  batch = [],
  undo = [],
  redo = [],
  locks = [],
  selection = [],
  notes = '',
  activeCard,
  docId,
  seed,
  board,
  frame,
  analysis,
  productionOK = false,
  playing = false,
  busy = false,
  autoPlay = false,
  path = [],
  hearts = 3,
  inspect = '',
  zoom = 1,
  pan = [0, 0],
  drag,
  activeWorker,
  generator,
  timer;
const groups = ['arrows', 'woodBlocks', 'holes', 'bounces'];
function normalize(raw) {
  const { width, height, level, hand } = raw;
  if (
    ![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 100) ||
    !Array.isArray(raw.arrows) ||
    (level != null && (!Number.isInteger(level) || level < 1))
  )
    throw Error('Expected Flutter board dimensions and arrows.');
  const b = clone({
    width,
    height,
    level: level || 1,
    hand,
    arrows: raw.arrows,
    holes: raw.holes || [],
    woodBlocks: raw.woodBlocks || raw.rubbers || [],
    bounces: raw.bounces || [],
    boardMask: raw.boardMask?.length ? raw.boardMask : shapeMask(width, height, 'Rectangle'),
  });
  if (
    b.boardMask.length !== height ||
    b.boardMask.some((row) => typeof row !== 'string' || row.length !== width || /[^.#]/.test(row))
  )
    throw Error('Invalid paper mask');
  for (const a of b.arrows)
    if (
      !Array.isArray(a.cells) ||
      a.cells.length < 2 ||
      !Number.isInteger(a.color) ||
      a.color < 0 ||
      a.color > 7 ||
      !Number.isInteger(a.id) ||
      !Number.isInteger(a.dir) ||
      (a.ghostMark != null && !Number.isInteger(a.ghostMark))
    )
      throw Error('Invalid pencil data');
  for (const a of b.woodBlocks)
    if (![a.w, a.h].every((n) => Number.isInteger(n) && n > 0 && n <= 100))
      throw Error('Invalid block size');
  for (const a of groups.flatMap((k) => b[k]))
    for (const c of cells(a))
      if (!Number.isInteger(c?.x) || !Number.isInteger(c?.y)) throw Error('Invalid coordinates');
  return b;
}
function cells(a) {
  if (a.cells) return a.cells;
  if (a.entrance) return [a.entrance, a.exit];
  if (a.w)
    return Array.from({ length: a.w * a.h }, (_, i) => ({
      x: a.x + (i % a.w),
      y: a.y + Math.floor(i / a.w),
    }));
  return [a];
}
const all = () => groups.flatMap((k) => board[k]),
  find = (id) => (id == null ? undefined : all().find((a) => a.id === id)),
  fresh = (start = 0) => {
    while (find(start)) start++;
    return start;
  };
const key = (a) => (a.entrance ? 'P' + board.holes.indexOf(a) : a.id);
const selected = () => all().filter((a) => selection.includes(key(a)));
const same = (a, b) => xy(a) === xy(b);
function snapshot() {
  return clone({ board, locks, selection });
}
function commit(fn) {
  if (playing || busy) return;
  undo.push(snapshot());
  redo = [];
  fn();
  refresh();
}
function restore(from, to) {
  if (playing || !from.length) return;
  to.push(snapshot());
  ({ board, selection, locks } = from.pop());
  refresh();
}
function updateOptions() {
  const portals = num('qty3'),
    rubbers = num('qty6');
  $('portalOptions').hidden = portals < 2;
  $('bounds').hidden = val('chains') === 'Disabled';
  $('crossing').hidden = !portals || !rubbers;
  $('multiple').hidden = !rubbers;
  $('depends').hidden = !portals;
  $('dimensions').hidden = on('auto');
}
function syncCounts(b) {
  counts(b).forEach((n, i) => ($('qty' + i).value = n));
  updateOptions();
}
function openBoard(b, meta = {}) {
  if (busy) return;
  board = normalize(b);
  locks = clone(meta.locks || []);
  selection = [];
  undo = [];
  redo = [];
  docId = meta.id;
  seed = meta.seed ?? b.seed;
  syncCounts(board);
  if (!meta.card) {
    $('shape').value = board.boardMask.some((r) => r.includes('.')) ? 'Custom' : 'Rectangle';
    $('w').value = board.width;
    $('h').value = board.height;
  }
  activeCard?.classList.remove('active');
  activeCard = meta.card;
  activeCard?.classList.add('active');
  $('name').value = meta.name || 'Untitled puzzle';
  $('number').value = meta.number ?? b.level ?? '';
  showFilename();
  notes = meta.notes || '';
  $('previewTitle').textContent = val('name');
  $('phase').value = meta.phase || 'Draft';
  $('modal').close();
  fit();
  edit();
}
function fit() {
  zoom = 1;
  pan = [0, 0];
  layout();
}
function layout() {
  $('fit').hidden = zoom === 1 && !pan.some(Boolean);
  const stage = $('stage'),
    size = Math.min(stage.clientWidth, stage.clientHeight) * zoom;
  Object.assign($('plane').style, {
    width: size + 'px',
    height: size + 'px',
    marginLeft: pan[0] + 'px',
    marginTop: pan[1] + 'px',
  });
}
new ResizeObserver(layout).observe($('stage'));
function scale(n) {
  zoom = Math.max(0.4, Math.min(5, zoom * n));
  layout();
}
click('fit', fit);
$('stage').onwheel = (e) => {
  e.preventDefault();
  scale(e.deltaY > 0 ? 0.9 : 1.1);
};
function worker() {
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  const w = new Worker(url);
  URL.revokeObjectURL(url);
  return w;
}
function refresh() {
  inspect = '';
  analysis = frame = null;
  productionOK = false;
  activeWorker?.terminate();
  clearTimeout(timer);
  $('history').hidden = playing || !(undo.length || redo.length);
  $('undo').disabled = !undo.length;
  $('redo').disabled = !redo.length;
  $('status').className = '';
  $('status').textContent = 'Checking routes…';
  $('stats').textContent = '';
  $('status').title = '';
  $('run').disabled = true;
  $('export').disabled = $('play').disabled = true;
  panel();
  sceneAPI.load(board);
  timer = setTimeout(check, 90);
}
function check() {
  clearTimeout(timer);
  activeWorker?.terminate();
  const w = (activeWorker = worker());
  w.onmessage = ({ data }) => {
    productionOK = !data.errors?.length && !!data.frames;
    apply(data);
    w.terminate();
  };
  w.postMessage({ board, path });
}
function summary(b, data) {
  const frames = data?.frames || [],
    initial = frames[0],
    steps = [],
    used = new Set(),
    events = [],
    depth = new Map(),
    wait = new Map();
  let distance = 0,
    multi = false,
    interactions = 0;
  for (const f of frames) {
    const e = f.moves[f.hint];
    if (!e) continue;
    steps.push(f.hint);
    for (const move of Object.values(f.moves))
      for (const m of move.members) if (m.blocker != null && m.blocker >= 1000) used.add(m.blocker);
    const ids = e.members.map((m) => m.id),
      rank = 1 + Math.max(...ids.map((id) => wait.get(id) || 0));
    for (const id of ids) depth.set(id, rank);
    const ev = [];
    if (e.wake.length) ev.push('wakes ' + e.wake.join(','));
    if (ids.length > 1) ev.push('pair ' + ids.join('+'));
    for (const i of e.closed) {
      used.add('P' + i);
    }
    for (const m of e.members) {
      distance += m.path.length - m.portals.length;
      for (const [j, idx] of m.portals.entries()) {
        ev.push('P' + (j + 1) + ' ' + m.path[idx - 1] + ' → ' + m.path[idx]);
      }
      if (m.turns.length > 1) multi = true;
      for (const [, id] of m.turns) {
        ev.push('bounce ' + id);
        used.add(id);
      }
    }
    if (ev.length) events.push(f.hint + ' ' + ev.join(', '));
    interactions += ev.length;
    for (const move of Object.values(f.moves))
      if (move.members.some((m) => ids.includes(m.blocker)))
        for (const m of move.members) wait.set(m.id, Math.max(rank, wait.get(m.id) || 0));
  }
  const free = Object.entries(initial?.moves || {})
    .filter(([, e]) => e.outcome === 'escaped')
    .map(([k]) => k);
  const ratio =
    new Set(free.map((k) => k.slice(0, -1))).size / Math.max(1, b.arrows.length - counts(b)[4]);
  const chain = Math.max(0, ...depth.values()),
    warnings = [];
  if (ratio > 0.65) warnings.push('Most pencils are immediately free.');
  b.holes.forEach((_, i) => {
    if (!used.has('P' + i)) warnings.push('Portal ' + (i + 1) + ' unused on this solution.');
  });
  for (const a of [...b.bounces, ...b.woodBlocks])
    if (!used.has(a.id)) warnings.push('No observed impact from ' + a.id + '.');
  for (const a of b.arrows.filter((p) => p.double)) {
    const h = initial?.moves[a.id + 'H'],
      t = initial?.moves[a.id + 'T'];
    if (h?.outcome === 'escaped' && t?.outcome === 'escaped')
      warnings.push('Both tips of ' + a.id + ' start clear.');
  }
  const density =
    b.arrows.reduce((n, a) => n + a.cells.length, 0) /
    Math.max(1, b.boardMask.join('').split('#').length - 1);
  const difficulty = ['Easy', 'Medium', 'Hard', 'Expert'][
    Math.min(3, Math.floor((chain + interactions * 0.55 + (1 - ratio) * 3 + distance / 25) / 4))
  ];
  return {
    steps,
    free,
    chain,
    events,
    multi,
    interactions,
    distance,
    warnings,
    density,
    difficulty,
    ratio,
  };
}
function apply(data) {
  analysis = data;
  frame = data.frames?.[0];
  const s = summary(board, data),
    errors = data.errors || [data.error];
  const valid = !errors.length;
  $('status').className = !valid ? 'red' : s.warnings.length || !productionOK ? 'amber' : 'green';
  const warnings = [
    ...new Set(
      s.warnings.map((w) =>
        w.startsWith('Portal')
          ? 'Unused portal'
          : w.startsWith('No observed')
            ? 'Unused obstacle'
            : w.startsWith('Both tips')
              ? 'Both tips clear'
              : w,
      ),
    ),
  ];
  $('status').textContent = valid
    ? warnings.length
      ? 'Solvable · ' + warnings[0]
      : '✓ Solvable'
    : errors.join(' · ');
  $('status').title = s.warnings.join('\n');
  $('play').disabled = $('run').disabled = !valid;
  $('export').disabled = !productionOK || playing;
  $('stats').textContent = valid
    ? playing
      ? s.steps.length + ' moves left'
      : s.difficulty + ' · ' + s.steps.length + ' moves'
    : '';
  sceneAPI.draw();
}
function orient(a) {
  const c = a.cells.at(-1),
    d = a.cells.at(-2);
  a.dir = vectors.findIndex(([x, y]) => x === c.x - d.x && y === c.y - d.y);
}
function unlink(a) {
  if (!a.cells) return;
  for (const p of board.arrows) {
    if (p.tape === a.id) delete p.tape;
    if (p.ghostFrom === a.id) {
      delete p.ghostFrom;
      delete p.ghostMark;
    }
  }
  if (a.ghostFrom != null && find(a.ghostFrom)) delete find(a.ghostFrom).ghostMark;
  delete a.tape;
  delete a.ghostFrom;
  delete a.ghostMark;
}
function remove() {
  if (!selection.length) return;
  commit(() => {
    const drop = selected(),
      kept = all().filter((a) => locks.includes(key(a)) && !drop.includes(a));
    drop.forEach(unlink);
    for (const k of groups) board[k] = board[k].filter((a) => !drop.includes(a));
    locks = kept.map(key);
    selection = [];
  });
}
function move(a, dx, dy, end) {
  for (const c of a.cells || (a.entrance ? (end ? [a[end]] : cells(a)) : [a])) {
    c.x += dx;
    c.y += dy;
  }
}
function duplicate() {
  const list = selected();
  if (!list.length) return;
  if (list.some(shortDouble)) {
    $('notice').textContent = 'Cannot duplicate a double-headed pencil shorter than 3 cells.';
    return;
  }
  commit(() => {
    selection = [];
    for (const a of list) {
      const k = groups.find((k) => board[k].includes(a)),
        b = clone(a);
      if (!b.entrance) b.id = fresh(b.cells ? 0 : 1000);
      delete b.tape;
      delete b.ghostMark;
      delete b.ghostFrom;
      move(b, 1, 1);
      board[k].push(b);
      selection.push(key(b));
    }
  });
}
function rotate() {
  if (selection.length)
    commit(() =>
      selected().forEach((a) => {
        if (a.cells) {
          const { x, y } = a.cells[0];
          a.cells = a.cells.map((c) => ({ x: x + y - c.y, y: y + c.x - x }));
          orient(a);
        } else if (a.orientation) a.orientation = a.orientation === '/' ? '\\' : '/';
        else if (a.w) [a.w, a.h] = [a.h, a.w];
      }),
    );
}
function panel() {
  const box = $('selection');
  box.replaceChildren();
  const list = selected(),
    a = list[0];
  if (!a) return;
  const locked = selection.every((k) => locks.includes(k));
  if (list.length === 1 && a.cells)
    buttons(box, {
      Reverse: () =>
        commit(() => {
          a.cells.reverse();
          orient(a);
        }),
    });
  buttons(box, {
    Rotate: rotate,
    Duplicate: duplicate,
    Delete: remove,
    [locked ? 'Unlock' : 'Lock']: () =>
      commit(() => {
        locks = locked
          ? locks.filter((k) => !selection.includes(k))
          : [...new Set([...locks, ...selection])];
      }),
  });
}
function place(c, a, shift) {
  selection = !a
    ? []
    : shift
      ? selection.includes(key(a))
        ? selection.filter((k) => k !== key(a))
        : [...selection, key(a)]
      : [key(a)];
  panel();
  sceneAPI.draw();
}
function locate(e) {
  const r = $('overlay').getBoundingClientRect(),
    [ox, oy] = sceneAPI.dots({ x: 0, y: 0 }),
    [xx, yx] = sceneAPI.dots({ x: 1, y: 0 }),
    [xy, yy] = sceneAPI.dots({ x: 0, y: 1 });
  const u = ((e.clientX - r.left) * 1080) / r.width - ox,
    v = ((e.clientY - r.top) * 1080) / r.height - oy;
  const det = (xx - ox) * (yy - oy) - (yx - oy) * (xy - ox);
  return {
    x: Math.round((u * (yy - oy) - v * (xy - ox)) / det),
    y: Math.round((v * (xx - ox) - u * (yx - oy)) / det),
  };
}
$('stage').oncontextmenu = (e) => e.preventDefault();
$('stage').onpointerdown = (e) => {
  if (e.target.closest('#selection')) return;
  if (busy) return;
  const c = locate(e),
    a = all().find(
      (a) => (!playing || !a.cells || frame?.live.includes(a.id)) && cells(a).some((p) => same(p, c)),
    );
  if (e.button || e.altKey) drag = { pan: [...pan], x: e.clientX, y: e.clientY };
  else if (playing) {
    if (!frame) return;
    if (a?.cells) {
      const dist = (p) => (c.x - p.x) ** 2 + (c.y - p.y) ** 2;
      play(
        Math.min(a.id, a.tape ?? a.id) +
          (a.double && dist(a.cells[0]) < dist(a.cells.at(-1)) ? 'T' : 'H'),
      );
    }
  } else if (a && !e.shiftKey) {
    if (!selection.includes(key(a))) place(c, a, false);
    drag = {
      c,
      a,
      pointerX: e.clientX,
      pointerY: e.clientY,
      end: a.entrance && selection.length === 1 ? (same(c, a.entrance) ? 'entrance' : 'exit') : null,
    };
  } else if (c.x >= 0 && c.y >= 0 && c.x < board.width && c.y < board.height) place(c, a, e.shiftKey);
  if (drag) $('stage').setPointerCapture(e.pointerId);
};
$('stage').onpointermove = (e) => {
  if (drag?.pan) {
    pan = [drag.pan[0] + e.clientX - drag.x, drag.pan[1] + e.clientY - drag.y];
    layout();
  } else if (drag) {
    drag.to = locate(e);
    sceneAPI.draw();
  }
};
$('stage').onpointerup = (e) => {
  const d = drag;
  drag = null;
  if (!d?.c) return;
  const c = Math.hypot(e.clientX - d.pointerX, e.clientY - d.pointerY) < 5 ? d.c : locate(e);
  if (!same(d.c, c)) commit(() => selected().forEach((a) => move(a, c.x - d.c.x, c.y - d.c.y, d.end)));
  else place(c, d.a, false);
};
// Selection, drag feedback and the in-game hint are the only markings.
window.decorate = (ctx, dots, size) => {
  if (!board) return;
  function mark(c, color) {
    const [x, y] = dots(c);
    ctx.strokeStyle = color;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(x - size * 0.44, y - size * 0.44, size * 0.88, size * 0.88, size * 0.13);
    ctx.stroke();
  }
  if (playing) {
    for (const m of frame?.moves[inspect]?.members || []) {
      const a = find(m.id);
      mark(m.tip === 'tail' ? a.cells[0] : a.cells.at(-1), '#00885a');
    }
    return;
  }
  for (const a of all()) {
    if (locks.includes(key(a))) mark(cells(a)[0], '#c78414');
    if (selection.includes(key(a)))
      for (const c of cells(a)) {
        mark(c, '#5347e6');
        if (drag?.to)
          mark({ x: c.x + drag.to.x - drag.c.x, y: c.y + drag.to.y - drag.c.y }, '#5347e685');
      }
  }
};
function edit() {
  if (busy) return;
  playing = autoPlay = false;
  path = [];
  hearts = 3;
  mode();
  refresh();
  msg('');
}
function mode() {
  $('left').inert = playing;
  $('game').hidden = !playing;
  $('history').hidden = playing || !(undo.length || redo.length);
  $('selection').hidden = playing;
  $('edit').hidden = !playing;
  $('play').hidden = playing;
  $('save').disabled = playing;
  $('play').classList.toggle('active', playing);

  $('hearts').textContent = playing ? '♥'.repeat(hearts) + '♡'.repeat(3 - hearts) : '';
  $('run').textContent = autoPlay ? 'Pause' : 'Auto play';
}
function start() {
  if (busy || !frame) return;
  if (playing) {
    playing = false;
    edit();
    playing = true;
    mode();
    msg('Restarted · tap a pencil to escape.');
    return;
  }
  playing = true;
  autoPlay = false;
  inspect = '';
  path = [];
  hearts = 3;
  mode();
  sceneAPI.load(board);
  $('export').disabled = true;
  msg('Tap a pencil to escape.');
}
async function play(k) {
  if (!playing || busy || !hearts || !frame?.moves[k]) return;
  const e = frame.moves[k];
  if (e.outcome === 'ignored') return msg('Free its matching pencil first.');
  busy = true;
  inspect = '';
  $('left').inert = true;
  await sceneAPI.play(e);
  if (e.outcome === 'escaped') {
    path.push(k);
    if (k === frame.hint) apply({ ...analysis, frames: analysis.frames.slice(1) });
    else {
      frame = null;
      check();
      while (!frame) await new Promise((r) => setTimeout(r, 20));
    }
  } else hearts--;
  busy = false;
  if (!hearts || !frame.live.length || !frame.hint) autoPlay = false;
  mode();
  msg(
    !hearts
      ? 'Out of hearts · Restart'
      : !frame.live.length
        ? 'Solved!'
        : !frame.hint
          ? 'No solution left · Restart'
          : 'Tap a pencil to escape.',
  );
  if (autoPlay)
    setTimeout(() => {
      if (autoPlay) play(frame.hint);
    }, 280);
}
click('play', start);
click('restart', start);
click('edit', edit);
click('hint', () => {
  inspect = frame?.hint;
  sceneAPI.draw();
});
click('run', () => {
  if (!playing && !$('play').disabled) start();
  if (!playing || !frame?.hint || !hearts) return;
  autoPlay = !autoPlay;
  mode();
  if (autoPlay) play(frame?.hint);
});

click('undo', () => restore(undo, redo));
click('redo', () => restore(redo, undo));
function dims() {
  const width = num('w'),
    height = num('h'),
    type = val('shape');
  if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 100))
    throw Error('Dimensions must be 1–100.');
  const boardMask =
    type === 'Custom'
      ? Array.from({ length: height }, (_, i) =>
          (board.boardMask[i] || '').padEnd(width, '#').slice(0, width),
        )
      : shapeMask(width, height, type);
  return { width, height, boardMask };
}
const pieceNames = [
  'Regular pencils',
  'Double-headed',
  'Wooden blocks',
  'Portal pairs',
  'Connected pairs',
  'Ghost pairs',
  'Bouncy rubbers',
];
const symbols = [
  '<path d="m4 20 1-5L17 3l4 4L9 19zM14 6l4 4"/>',
  '<path d="M3 21l1-6L15 4l6-1-1 6L9 20zM4 15l5 5M15 4l5 5"/>',
  '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M5 10q6 4 10-5M10 19q2-6 9-6"/>',
  '<ellipse cx="6" cy="12" rx="4" ry="8"/><ellipse cx="18" cy="12" rx="4" ry="8"/>',
  '<path d="m10 13 4-4M7 10l-3 3a5 5 0 0 0 7 7l3-3M17 14l3-3a5 5 0 0 0-7-7l-3 3"/>',
  '<path d="M5 20V10a7 7 0 0 1 14 0v10l-4-3-3 3-3-3zM10 10v2m4-2v2"/>',
  '<path d="m3 14 11-11 7 7-10 10H8zM8 9l7 7"/>',
];
pieceNames.forEach((label, i) => {
  const row = document.createElement('div');
  row.className = 'quantity';
  row.innerHTML =
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="' +
    ['#2777ca', '#e66944', '#a67247', '#7355ca', '#278b83', '#5982ad', '#d85286'][i] +
    '" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' +
    symbols[i] +
    '</svg><label for="qty' +
    i +
    '">' +
    label +
    '</label><div class="stepper"><button aria-label="Decrease ' +
    label +
    '">−</button><input type="number" min="0" max="100" required id="qty' +
    i +
    '"><button aria-label="Increase ' +
    label +
    '">+</button></div>';
  $('quantities').append(row);
  const field = $('qty' + i);
  row.querySelectorAll('button').forEach(
    (b, k) =>
      (b.onclick = () => {
        if (k) field.stepUp();
        else field.stepDown();
        updateOptions();
      }),
  );
  field.oninput = updateOptions;
});
$('auto').onchange = updateOptions;
function miniature(b) {
  const center = (c) => [c.x + 0.5, c.y + 0.5].join(',');
  let out = '<svg viewBox="0 0 ' + b.width + ' ' + b.height + '">';
  b.boardMask.forEach((r, y) =>
    [...r].forEach((v, x) => {
      if (v === '#') out += '<rect x="' + x + '" y="' + y + '" width="1" height="1" fill="#f8edd3"/>';
    }),
  );
  for (const a of b.arrows) {
    out += '<g opacity="' + (a.ghostFrom == null ? 1 : 0.5) + '">';
    out +=
      '<polyline points="' +
      a.cells.map(center).join(' ') +
      '" stroke="' +
      colors[a.color] +
      '" fill="none" stroke-width=".55" stroke-linecap="round" stroke-linejoin="round"/>';
    const tip = (c, adj) => {
      const angle = (Math.atan2(c.y - adj.y, c.x - adj.x) * 180) / Math.PI;
      return (
        '<path transform="translate(' +
        center(c) +
        ') rotate(' +
        angle +
        ')" d="M-.21 -.3L.39 0L-.21 .3Z" fill="#302839"/>'
      );
    };
    out += tip(a.cells.at(-1), a.cells.at(-2));
    if (a.double) out += tip(a.cells[0], a.cells[1]);
    out += '</g>';
  }
  for (const a of [...b.woodBlocks, ...b.bounces]) {
    for (const c of cells(a))
      out +=
        '<rect x="' +
        (c.x + 0.1) +
        '" y="' +
        (c.y + 0.1) +
        '" width=".8" height=".8" rx=".15" fill="' +
        (a.w ? '#996538' : '#ef75ad') +
        '"/>';
  }
  for (const a of b.holes)
    for (const c of cells(a))
      out +=
        '<circle cx="' + (c.x + 0.5) + '" cy="' + (c.y + 0.5) + '" r=".43" fill="' + '#303455' + '"/>';
  return out + '</svg>';
}
function card(item, before) {
  const { b, seed, result, locks } = item,
    s = summary(b, result),
    id = batch.length + 1;
  const btn = document.createElement('button');
  btn.className = 'card';
  btn.innerHTML = miniature(b) + '<b>#' + id + '</b> · ' + s.difficulty;
  btn.title = s.steps.length + ' moves';
  btn.onclick = () => {
    if (busy) return;
    openBoard(b, {
      seed,
      number: activeCard ? val('number') : '',
      locks,
      name: 'Candidate ' + id,
      card: btn,
    });
  };
  $('tray').insertBefore(btn, before);
  batch.push(seed);
  $('batch').textContent = 'Candidates · ' + batch.length;
  return btn;
}
function generate() {
  if (generator) {
    generator.terminate();
    generator = null;
    $('notice').textContent = '';
    $('generate').textContent = 'Generate candidates';
    return;
  }
  const mode = $('keep').selectedIndex,
    base = clone(board);
  delete base.hand;
  if (mode === 3 && !selection.length)
    return ($('notice').textContent = 'Select pieces to preserve first.');
  const pinned = new Set(locks);
  if (mode === 2)
    for (const a of all())
      if (!a.cells || a.double || a.tape != null || a.ghostMark != null) pinned.add(key(a));
  if (mode === 3) selection.forEach((k) => pinned.add(k));
  if (mode === 4) board.arrows.filter((_, i) => i % 2 === 0).forEach((a) => pinned.add(a.id));
  for (const a of board.arrows)
    if (pinned.has(a.id))
      for (const p of board.arrows)
        if (p.id === a.tape || p.id === a.ghostFrom || p.ghostFrom === a.id) pinned.add(p.id);
  const newLocks = [];
  for (const k of groups) base[k] = base[k].filter((a, i) => pinned.has(key(board[k][i])));
  let index = 0;
  for (const h of board.holes)
    if (pinned.has(key(h))) {
      if (locks.includes(key(h))) newLocks.push('P' + index);
      index++;
    }
  newLocks.push(...locks.filter((k) => typeof k === 'number'));
  const keep = !!mode || !!pinned.size || val('shape') === 'Custom';
  if (!mode && !pinned.size) {
    if (!on('auto') && ![num('w'), num('h')].every((n) => Number.isInteger(n) && n > 0 && n <= 100))
      return ($('notice').textContent = 'Choose dimensions from 1 to 100.');
    if (!on('auto')) Object.assign(base, dims());
  }
  for (const i of pieceNames.keys()) if (!$('qty' + i).reportValidity()) return;
  const quantities = pieceNames.map((_, i) => num('qty' + i));
  if (![0, 1, 4, 5].some((i) => quantities[i] > 0))
    return ($('notice').textContent = 'Include at least one pencil or pencil pair.');
  const settings = {
    base,
    keep,
    quantities,
    shape: val('shape'),
    auto: on('auto'),
    min: 2,
    max: 4,
    style: 'Auto',
    difficulty: $('difficulty').selectedIndex,
    density: [0.36, 0.55, 0.74][$('density').selectedIndex],
  };
  const disabled = quantities[3] < 2 || val('chains') === 'Disabled';
  const rules = (settings.rules = {
    required: !disabled && val('chains') === 'Required',
    min: disabled ? 2 : num('minChain'),
    max: disabled ? 1 : val('maxChain') ? num('maxChain') : Number.MAX_SAFE_INTEGER,
    mixed: on('mixed'),
    multi: on('multi'),
    dependency: quantities[3] > 0 && on('dependency'),
  });
  if (
    !disabled &&
    (!Number.isSafeInteger(rules.min) ||
      !Number.isSafeInteger(rules.max) ||
      rules.min < 2 ||
      rules.max < rules.min)
  )
    return ($('notice').textContent = 'Use whole traversal counts with 2 ≤ minimum ≤ maximum.');
  if ((rules.required && quantities[3] < rules.min) || (rules.dependency && !quantities[3]))
    return ($('notice').textContent = 'Enable enough portal pairs for the requested journey.');
  const g = (generator = worker());
  let made = 0;
  const before = $('tray').firstChild,
    total = num('count'),
    source = board,
    sourceUndo = undo.length,
    sourceSelection = activeCard;
  $('generate').textContent = 'Stop generation';
  $('notice').textContent = 'Generating…';
  g.onmessage = ({ data }) => {
    if (data.item) {
      const btn = card({ ...data.item, locks: newLocks }, before);
      made++;
      $('notice').textContent = 'Generating ' + made + ' / ' + total;
      if (made === 1) {
        $('tray').scrollLeft = 0;
        if (
          !busy &&
          !playing &&
          !$('modal').open &&
          !$('saveDialog').open &&
          source === board &&
          sourceUndo === 0 &&
          !undo.length &&
          sourceSelection === activeCard
        )
          btn.click();
      }
      $('seed').value = data.item.seed + 1;
    } else if (data.done) {
      $('notice').textContent = data.error || '';
      g.terminate();
      generator = null;
      $('generate').textContent = 'Generate candidates';
    }
  };
  g.postMessage({ settings, seed: num('seed'), count: num('count') });
}
$('chains').onchange = updateOptions;
click('generate', generate);
const approved = (r) => ['Approved', 'Finalized'].includes(r.phase);
function persist() {
  localStorage.setItem(libraryKey, JSON.stringify(records));
}
function save() {
  if (playing || busy) return msg('Return to Edit before saving.');
  const phase = val('phase');
  if (approved({ phase }) && !productionOK)
    return msg('Production validation required for approval. Save a draft instead.');
  const idx = records.findIndex((r) => r.id === docId),
    now = new Date().toISOString();
  docId ??= crypto.randomUUID();
  const r = {
    id: docId,
    b: clone(board),
    locks: clone(locks),
    name: val('name') || 'Untitled puzzle',
    notes,
    phase,
    number: val('number'),
    seed,
    created: records[idx]?.created || now,
    modified: now,
    valid: productionOK,
    stats: summary(board, analysis),
  };
  if (idx < 0) records.push(r);
  else records[idx] = r;
  persist();
  msg('Saved locally · ' + r.name);
}
click('save', () => $('saveDialog').showModal());
click('cancelSave', () => $('saveDialog').close());
$('saveDialog').querySelector('form').onsubmit = () => {
  save();
  $('previewTitle').textContent = val('name') || 'Untitled puzzle';
};

function download(data, name) {
  const url = URL.createObjectURL(
    data instanceof Blob
      ? data
      : new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function levelFilename(n) {
  const number = Number(n);
  if (!Number.isInteger(number) || number < 1 || number > 100)
    throw Error('Enter a level number from 1 to 100.');
  return 'Level_' + String(number).padStart(2, '0') + '.json';
}
function showFilename() {
  try {
    $('filename').textContent = levelFilename(val('number'));
  } catch (e) {
    $('filename').textContent = '';
  }
}
$('number').oninput = showFilename;
function output(b, n) {
  levelFilename(n);
  const r = normalize(b);
  checkDoubleSpacing(r.arrows);
  r.level = Number(n);
  return r;
}
click('export', () => {
  if (!productionOK || playing) return;
  if (!$('number').reportValidity()) {
    $('number').focus();
    return;
  }
  download(output(board, val('number')), levelFilename(val('number')));
});
click('import', () => $('file').click());
$('file').onchange = async () => {
  try {
    const raw = JSON.parse(await $('file').files[0].text());
    const levels = raw.levels || raw;
    if (Array.isArray(levels)) browse(levels.map((b) => normalize(b.board || b)));
    else openBoard(levels.board || levels);
  } catch (e) {
    msg('Import failed · ' + e.message);
  }
  $('file').value = '';
};
function show(title) {
  $('title').textContent = title;
  $('list').replaceChildren();
  if (!$('modal').open) $('modal').showModal();
  return $('list');
}
function browse(levels) {
  const list = show('Choose a level · ' + levels.length);
  buttons(list, {
    'Copy all to library as drafts': () => {
      const now = new Date().toISOString();
      for (const raw of levels) {
        const b = normalize(raw);
        records.push({
          id: crypto.randomUUID(),
          b,
          name: 'Level ' + b.level,
          number: b.level,
          phase: 'Draft',
          created: now,
          modified: now,
          seed: raw.seed,
          locks: [],
        });
      }
      persist();
      library();
    },
  });
  for (const raw of levels) {
    const b = normalize(raw),
      row = document.createElement('div');
    row.className = 'record';
    row.innerHTML =
      miniature(b) + '<div>Level ' + esc(b.level) + ' · ' + b.arrows.length + ' pencils</div>';
    buttons(row, { Open: () => openBoard(raw, { name: 'Level ' + b.level, number: b.level }) });
    list.append(row);
  }
}
click('production', () => browse(catalog));
click('close', () => $('modal').close());
function coverage(list, rows) {
  const grid = document.createElement('div');
  grid.className = 'coverage';
  list.append(grid);
  const combos = [
    [1],
    [2],
    [3],
    [4],
    [5],
    [6],
    [3, 5],
    [3, 6],
    [5, 6],
    [3, 5, 6],
    [],
    [1, 2, 3, 4, 5, 6],
  ];
  const targets = [
    [65, 75],
    [45, 55],
    [65, 75],
    [40, 50],
    [55, 65],
    [50, 60],
    [35, 45],
    [30, 40],
    [30, 40],
    [20, 25],
    [10, 15],
    [5, 8],
  ];
  combos.forEach((ids, i) => {
    const n = rows.filter((r) =>
      ids.length ? ids.every((j) => counts(r.b)[j]) : r.stats?.multi,
    ).length;
    const share = (100 * n) / Math.max(rows.length, 1),
      [lo, hi] = targets[i];
    grid.insertAdjacentHTML(
      'beforeend',
      '<div class="' +
        (share >= lo && share <= hi ? 'green' : 'amber') +
        '">' +
        (i === 10 ? 'Multiple bounces' : i === 11 ? 'All six' : ids.map((j) => names[j]).join(' + ')) +
        ' · ' +
        share.toFixed(1) +
        '% / ' +
        lo +
        '–' +
        hi +
        '%</div>',
    );
  });
  list.insertAdjacentHTML(
    'beforeend',
    '<p>Introductions · 3 Double · 6 Wood · 9 Portal · 12 Connected · 15 Ghost · 20 Rubber. Drag rows to reorder.</p>',
  );
}
async function exportRows(rows, campaign, combined = false) {
  if (!rows.length) return alert('Choose levels first.');
  if (campaign && rows.length > 100)
    return alert('Move extra approved levels back to review before exporting the 100-level campaign.');
  const assigned = new Set();
  if (!campaign)
    for (const r of rows) {
      try {
        levelFilename(r.number);
      } catch (e) {
        return alert(r.name + ' · ' + e.message);
      }
      if (assigned.has(+r.number))
        return alert('Duplicate level number ' + r.number + '. Assign unique numbers before exporting.');
      assigned.add(+r.number);
    }
  const w = worker(),
    out = [];
  try {
    for (const [i, r] of rows.entries()) {
      let b;
      try {
        b = output(r.b, campaign ? i + 1 : r.number);
      } catch (error) {
        return alert(r.name + ' · ' + error.message);
      }
      const result = await new Promise((resolve) => {
        w.onmessage = (e) => resolve(e.data);
        w.postMessage({ board: b });
      });
      if (result.errors?.length || !result.frames)
        return alert(r.name + ' · ' + (result.errors?.join(' ') || 'Validation failed'));
      out.push(b);
    }
    if (combined) return download(out, 'curatedLevels.json');
    const files = Object.fromEntries(
      out.map((b) => [levelFilename(b.level), fflate.strToU8(JSON.stringify(b, null, 2))]),
    );
    download(
      new Blob([fflate.zipSync(files)], { type: 'application/zip' }),
      campaign ? 'Campaign.zip' : 'Levels.zip',
    );
  } finally {
    w.terminate();
  }
}
function library(campaign = false) {
  const rows = records.filter((r) => !campaign || approved(r)),
    list = show(campaign ? 'Campaign · ' + rows.length + ' / 100' : 'Local library · ' + rows.length);
  const picked = new Set();
  if (campaign) coverage(list, rows);
  buttons(
    list,
    campaign
      ? {
          'Export numbered ZIP': () => exportRows(rows, true),
          'Flutter catalog JSON': () => exportRows(rows, true, true),
        }
      : {
          'Export selected ZIP': () =>
            exportRows(
              rows.filter((r) => picked.has(r)),
              false,
            ),
        },
  );
  let previous = '';
  rows.forEach((r, i) => {
    const row = document.createElement('div'),
      b = r.b,
      n = i + 1,
      c = counts(b),
      combo = names.filter((_, j) => j && c[j]).join(' + ') || 'Regular';
    row.className = 'record';
    const warnings = [];
    if (campaign) {
      if (combo === previous) warnings.push('Repeated combination');
      previous = combo;
      if (c.some((v, j) => v && n < [1, 3, 6, 9, 12, 15, 20][j])) warnings.push('Early introduction');
      if (n >= 15 && [c[3], c[5], n >= 20 && c[6]].filter(Boolean).length < (n >= 35 ? 2 : 1))
        warnings.push('Missing signature mechanic');
      row.draggable = true;
      row.ondragstart = (e) => e.dataTransfer.setData('text/plain', r.id);
      row.ondragover = (e) => e.preventDefault();
      row.ondrop = (e) => {
        e.preventDefault();
        const source = records.find((x) => x.id === e.dataTransfer.getData('text/plain'));
        if (!source || source === r) return;
        const at = records.indexOf(r);
        records.splice(records.indexOf(source), 1);
        records.splice(at, 0, source);
        persist();
        library(true);
      };
    } else {
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.onchange = () => (input.checked ? picked.add(r) : picked.delete(r));
      row.append(input);
    }
    row.insertAdjacentHTML(
      'beforeend',
      miniature(b) +
        '<div><b>' +
        esc(campaign ? n : r.number || '—') +
        ' · ' +
        esc(r.name) +
        '</b> · ' +
        r.phase +
        ' · ' +
        (r.valid ? 'Solvable' : r.valid === false ? 'Unverified / invalid' : 'Unchecked') +
        '<br>' +
        combo +
        ' · ' +
        (r.stats?.difficulty || '—') +
        ' · Seed ' +
        esc(r.seed ?? '—') +
        '<br><small>' +
        esc(r.notes || '') +
        ' · Created ' +
        r.created.slice(0, 10) +
        ' · Updated ' +
        r.modified.slice(0, 10) +
        '</small><br><span class="amber">' +
        warnings.join(' · ') +
        '</span></div>',
    );
    buttons(row, { Open: () => openBoard(r.b, clone(r)) });
    if (!campaign)
      buttons(row, {
        Duplicate: () => {
          const now = new Date().toISOString();
          records.push({
            ...clone(r),
            id: crypto.randomUUID(),
            name: r.name + ' copy',
            phase: 'Draft',
            created: now,
            modified: now,
          });
          persist();
          library();
        },
        Delete: () => {
          if (confirm('Delete ' + r.name + '?')) {
            records = records.filter((x) => x !== r);
            if (docId === r.id) docId = null;
            persist();
            library();
          }
        },
      });
    list.append(row);
  });
}
click('library', () => library());
click('campaign', () => library(true));
document.onkeydown = (e) => {
  if ($('modal').open || $('saveDialog').open || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  if (!playing && !busy && activeCard && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    const next =
      e.key === 'ArrowLeft' ? activeCard.previousElementSibling : activeCard.nextElementSibling;
    if (next) {
      e.preventDefault();
      next.click();
      next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    return;
  }
  const k = e.key.toLowerCase(),
    cmd = e.metaKey || e.ctrlKey;
  const f = cmd
    ? {
        z: () => $(e.shiftKey ? 'redo' : 'undo').click(),
        y: () => $('redo').click(),
        s: save,
        d: duplicate,
      }[k]
    : {
        r: rotate,
        backspace: remove,
        delete: remove,

        escape: () => {
          selection = [];
          panel();
          sceneAPI.draw();
        },
      }[k];
  if (f) {
    e.preventDefault();
    f();
  }
};
window.addEventListener('error', (e) => msg(e.message));
openBoard(catalog[0], { name: 'Level 1', number: 1 });
