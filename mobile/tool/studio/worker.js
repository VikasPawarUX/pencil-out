const engine = (board, plan, path, rules, witness) =>
  JSON.parse(studioEngine(JSON.stringify({ board, plan, path, rules, witness })));
function candidate(s, seed) {
  let n = seed >>> 0;
  const rand = () => (n = (Math.imul(1664525, n) + 1013904223) >>> 0) / 4294967296;
  const int = (a, b) => a + Math.floor(rand() * (1 + b - a)),
    pick = (a) => a[int(0, a.length - 1)];
  let reason = 'No placement fits the requested shape, path rules and lengths';
  checkDoubleSpacing(s.base.arrows);
  const fixed = counts(s.base);
  const style = s.style === 'Auto' ? pick(['Chain', 'Branching']) : s.style;
  if (fixed.some((n) => !Number.isInteger(n)))
    throw Error('Repair incomplete preserved pairs before regeneration.');
  if (s.quantities.some((n, i) => !Number.isInteger(n) || n < fixed[i]))
    throw Error(
      'The requested counts conflict with preserved pieces. Unlock them or increase the counts.',
    );
  const [r, d, w, p, t, g, m] = s.quantities.map((n, i) => n - fixed[i]);
  const curved = (a) =>
    a.cells.some((c) => c.x !== a.cells[0].x) && a.cells.some((c) => c.y !== a.cells[0].y);
  const regular = (a) => !a.double && a.tape == null && a.ghostMark == null;
  if (d && s.max < 3) throw Error('Double-headed pencils need at least 3 cells.');
  const exhausted = 'No suitable candidate within the generation budget. ';
  if (!s.quantities[3] && s.quantities[2] > s.quantities[1]) {
    throw Error(
      exhausted +
        'Without portals each permanent block needs a separate double-headed escape choice.',
    );
  }
  const total = r + d + 2 * (t + g);
  const existing = s.base.arrows;
  const fixedBends = existing.filter(curved).length;
  const fixedRegularBends = existing.filter((a) => regular(a) && curved(a)).length;
  for (let attempt = 0; attempt < 75; attempt++) {
    const b = structuredClone(s.base);
    if (s.rules?.required && p + fixed[3] < s.rules.min) {
      reason = 'Too few portal pairs';
      continue;
    }
    const size = Math.ceil(
      Math.sqrt((((r + d + 2 * t + 2 * g) * (s.min + s.max)) / 2 + w + 2 * p + m) / s.density),
    );
    if (!s.keep) {
      const side = Math.max(4, size);
      if (s.auto) b.width = b.height = Math.min(30, side + (s.shape === 'Rectangle' ? 0 : 1));
      b.boardMask = shapeMask(
        b.width,
        b.height,
        s.shape === 'Auto' ? pick(['Rectangle', 'L', 'U', 'T', 'Cross', 'Stairs']) : s.shape,
      );
    }
    const free = new Map();
    b.boardMask.forEach((row, y) =>
      [...row].forEach((v, x) => {
        if (v === '#') free.set(x + ',' + y, { x, y });
      }),
    );
    const used = new Set();
    for (const a of b.arrows) {
      used.add(a.id);
      a.cells.forEach((c) => free.delete(xy(c)));
    }
    for (const h of b.holes) for (const c of [h.entrance, h.exit]) free.delete(xy(c));
    for (const a of [...b.woodBlocks, ...b.bounces]) {
      used.add(a.id);
      for (let i = 0; i < (a.w || 1); i++)
        for (let j = 0; j < (a.h || 1); j++) free.delete(a.x + i + ',' + (a.y + j));
    }
    const spare = free.size - total * s.min - w - 2 * p - m;
    if (spare < d * Math.max(0, 3 - s.min)) {
      reason = 'Too few free paper cells for these quantities';
      continue;
    }
    // Allocate bends before placement. Retrying a hard-to-place pencil
    // must not silently bias the result toward short straight pieces.
    const half = (n) => Math.floor((n + int(0, 1)) / 2);
    const bends = Math.min(
      total,
      spare,
      b.width === 1 || b.height === 1 ? 0 : total,
      Math.max(0, half(existing.length + total) - fixedBends),
    );
    const regularBends = Math.max(
      0,
      bends - (total - r),
      Math.min(bends, r, half(s.quantities[0]) - fixedRegularBends),
    );
    function mix(n, k) {
      const flags = Array.from({ length: n }, (_, i) => i < k);
      for (let i = n - 1; i > 0; i--) {
        const j = int(0, i);
        [flags[i], flags[j]] = [flags[j], flags[i]];
      }
      return flags;
    }
    const plain = mix(r, regularBends),
      special = mix(total - r, bends - regularBends);
    // Give touching pencils distinct colors. Ghost matches share their color.
    function colorGroup(group) {
      const avoid = new Set();
      const near = (a, b) =>
        a.cells.some((c) => b.cells.some((q) => Math.abs(c.x - q.x) + Math.abs(c.y - q.y) === 1));
      for (const a of group) {
        if (a.ghostFrom != null) continue;
        const match = group.find((q) => q.ghostFrom === a.id);
        avoid.clear();
        for (const q of b.arrows) if (near(a, q) || (match && near(match, q))) avoid.add(q.color);
        if (a.partner != null && a !== group[0]) avoid.add(group[0].color);
        const colors = [0, 1, 2, 3, 4, 5, 6, 7].filter((x) => !avoid.has(x));
        if (!colors.length) return false;
        if (avoid.has(a.color)) a.color = pick(colors);
        if (match) match.color = a.color;
      }
      return true;
    }
    const id = (i = 0) => {
      while (used.has(i)) i++;
      used.add(i);
      return i;
    };
    // Construct in reverse escape order. Each new group is a potential
    // predecessor on a known route, including the free lane of a taped pair.
    let plan = [];
    if (b.arrows.length) {
      const result = engine(b);
      if (result.errors.length) {
        reason = 'Preserved layout: ' + result.errors[0];
        continue;
      }
      plan = result.frames.map((f) => f.hint).filter(Boolean);
    }
    const replay = (trial = b, alternatives = false) =>
      JSON.parse(studioEngine(JSON.stringify({ board: trial, plan, routes: true, alternatives })));
    const jobs = [
      ...Array(t).fill('tape'),
      ...Array(g).fill('ghost'),
      ...Array(d).fill('double'),
      ...Array(r).fill('single'),
    ];
    const ray = (start, dir) => {
      const [dx, dy] = vectors[dir],
        out = [];
      let { x, y } = start;
      while ((x += dx) >= 0 && x < b.width && (y += dy) >= 0 && y < b.height) out.push(x + ',' + y);
      return out;
    };
    function pencil(i, dir, bend, exclude, doubleHeaded = false, anchor) {
      if (!free.size) return;
      const length = int(Math.max(s.min, bend || doubleHeaded ? 3 : 2), s.max);
      const turn = bend ? int(1, length - 2) : 0;
      const other = (dir + pick([1, 3])) % 4;
      // Translate a sampled body onto a chosen clearance cell.
      const offsets = [{ x: 0, y: 0 }];
      for (let j = 1; j < length; j++) {
        const [dx, dy] = vectors[j <= turn ? other : dir],
          prev = offsets.at(-1);
        offsets.push({ x: prev.x + dx, y: prev.y + dy });
      }
      const origin = anchor || pick([...free.values()]);
      const pivot = anchor ? pick(offsets) : offsets[0];
      const cells = offsets.map((c) =>
        free.get(origin.x + c.x - pivot.x + ',' + (origin.y + c.y - pivot.y)),
      );
      if (cells.some((c) => !c || exclude?.cells.includes(c))) return;
      return { id: i, cells, dir, color: int(0, 7) };
    }
    let failed = false,
      woodLeft = w;
    const priority = new Set();
    for (const job of jobs) {
      const bend = (job === 'single' ? plain : special).pop();
      const partnerBend = job === 'ghost' || job === 'tape' ? special.pop() : false;
      const pair = job === 'tape' || job === 'ghost',
        i = id(),
        j = pair ? id() : null;
      const routes = replay().routes;
      const lanes = routes.flatMap((q) => q.path.filter((c) => free.has(c)));
      const urgent = [...priority].filter((c) => free.has(c));
      const anchors = urgent.length ? urgent : lanes;
      const woodId = job === 'double' && woodLeft ? id(1000) : null;
      let best,
        score = -Infinity;
      for (let k = 0; k < (pair ? 360 : 140); k++) {
        const target = anchors.length && k % 4 !== 3 ? free.get(pick(anchors)) : null;
        const a = pencil(i, int(0, 3), bend, null, job === 'double', target);
        if (!a) continue;
        const group = [a],
          steps = [i + 'H'];
        if (pair) {
          const c = pencil(j, job === 'tape' ? a.dir : int(0, 3), partnerBend, a);
          if (!c) continue;
          group.push(c);
          if (job === 'tape') {
            a.tape = j;
            c.tape = i;
          } else {
            // The ghost must have a clear geometric route before activation.
            const lane = ray(c.cells.at(-1), c.dir);
            if (a.cells.some((cell) => lane.includes(xy(cell)))) continue;
            let mark = 1;
            while (b.arrows.some((x) => x.ghostMark === mark)) mark++;
            a.ghostMark = c.ghostMark = mark;
            c.color = a.color;
            c.ghostFrom = i;
            steps.push(j + 'H');
          }
        }
        let block,
          alternative = [],
          forced = false;
        if (job === 'double') {
          a.double = true;
          steps[0] = i + 'T';
          alternative = ray(a.cells.at(-1), a.dir);
          const stop = alternative.findIndex(
            (c) => !free.has(c) && b.arrows.some((q) => q.cells.some((v) => xy(v) === c)),
          );
          forced = stop >= 0;
          if (woodId != null) {
            const sites = alternative.filter(
              (c) => free.has(c) && !lanes.includes(c) && !a.cells.includes(free.get(c)),
            );
            if (!sites.length || forced) continue;
            block = { ...free.get(pick(sites)), id: woodId, w: 1, h: 1 };
          } else if (!forced && !alternative.some((c) => free.has(c))) continue;
        }
        const proposed = [...steps, ...plan];
        const trial = { ...b, arrows: b.arrows.concat(group) };
        if (block) trial.woodBlocks = b.woodBlocks.concat(block);
        if (!engine(trial, proposed).ok) continue;
        const body = group.flatMap((q) => q.cells.map(xy));
        const hits = lanes.filter((c) => body.includes(c)).length;
        const open = group
          .flatMap((q) => ray(q.cells.at(-1), q.dir))
          .filter((c) => free.has(c) && !body.includes(c));
        if (job === 'tape' && !open.length) continue;
        const merit =
          rand() +
          (urgent.some((c) => body.includes(c)) ? 12 : 0) +
          (forced ? 6 : 0) +
          (hits ? 4 : 0) +
          Math.min(3, open.length) * 0.45 +
          s.difficulty *
            (style === 'Branching'
              ? hits
              : +routes.slice(0, 2).some((q) => q.path.some((c) => body.includes(c))));
        if (merit > score) {
          best = {
            group,
            proposed,
            block,
            targets:
              job === 'tape' ? open : job === 'double' && !forced && !block ? alternative : [],
          };
          score = merit;
        }
        if (k > 24 + s.difficulty * 6 && (!urgent.length || score >= 12)) break;
      }
      if (!best || !colorGroup(best.group)) {
        failed = true;
        break;
      }
      plan = best.proposed;
      if (best.block) {
        woodLeft--;
        b.woodBlocks.push(best.block);
        free.delete(xy(best.block));
      }
      priority.clear();
      best.targets.forEach((c) => priority.add(c));
      for (const a of best.group) {
        b.arrows.push(a);
        a.cells.forEach((c) => free.delete(xy(c)));
      }
    }
    if (failed) continue;

    // Assign props to real, replayable journeys. Every trial preserves the
    // removal order. Recompute paths after each change, including reflections
    // and one-use closures, before choosing another site.
    const tapeLanes = new Set(
      b.arrows.filter((q) => q.tape != null).flatMap((q) => ray(q.cells.at(-1), q.dir)),
    );
    const available = (c) => free.has(c) && !tapeLanes.has(c);
    const eligible = (q) => b.arrows.find((a) => a.id === q.id).tape == null;
    let proof = replay();
    function attach(type, count = 1) {
      const portal = type === 'portal';
      const sites = proof.routes.filter(eligible).flatMap((q) => {
        if (portal && q.portals.length + count > (s.rules?.max ?? Infinity)) return [];
        if (!portal && q.turns.length && s.rules?.multi === false) return [];
        if (s.rules?.mixed === false && (portal ? q.turns.length : q.portals.length)) return [];
        return q.path.filter(available).map((cell) => ({ cell, q }));
      });
      if (!sites.length) return false;
      const before = proof.routes.reduce(
        (sum, q) => sum + (portal ? q.portals : q.turns).length,
        0,
      );
      const mirrorId = portal ? null : id(1000);
      const occupied = new Set(b.arrows.flatMap((q) => q.cells.map(xy)));
      const exits = [...free.values()].filter((c) => available(xy(c)));
      for (let tries = 0; tries < 64; tries++) {
        const { cell, q } = pick(sites);
        const prop = free.get(cell);
        const trial = { ...b };
        const reserved = new Set([cell]);
        if (portal) {
          const holes = b.holes.slice();
          let entrance = prop;
          // Build a chain on consecutive legs of the same journey.
          const index = q.path.indexOf(cell);
          const prev = index ? q.path[index - 1].split(',').map(Number) : null;
          const actor = b.arrows.find((a) => a.id === q.id);
          const tail = plan.includes(q.id + 'T');
          const start = tail ? actor.cells[0] : actor.cells.at(-1);
          const dx = prop.x - (prev ? prev[0] : start.x),
            dy = prop.y - (prev ? prev[1] : start.y);
          const next = (c) => c.x + dx + ',' + (c.y + dy);
          for (let leg = 0; leg < count; leg++) {
            const choices = exits.filter(
              (c) =>
                !reserved.has(xy(c)) &&
                xy(c) !== next(entrance) &&
                (leg === count - 1 || (available(next(c)) && !reserved.has(next(c)))),
            );
            if (!choices.length) break;
            const blocked = leg === count - 1 ? choices.filter((c) => occupied.has(next(c))) : [];
            const exit = pick(
              blocked.length && (s.rules?.dependency || rand() < 0.65) ? blocked : choices,
            );
            holes.push({ entrance, exit });
            reserved.add(xy(exit));
            if (leg < count - 1) {
              entrance = free.get(next(exit));
              reserved.add(xy(entrance));
            }
          }
          if (holes.length !== b.holes.length + count) continue;
          trial.holes = holes;
        } else {
          trial.bounces = b.bounces.concat({
            ...prop,
            id: mirrorId,
            orientation: pick(['/', '\\']),
          });
        }
        const nextProof = replay(trial);
        if (!nextProof.ok) continue;
        const changed = nextProof.routes.find((r) => r.id === q.id);
        if (changed.path.join(';') === q.path.join(';')) continue;
        const after = nextProof.routes.reduce(
          (sum, r) => sum + (portal ? r.portals : r.turns).length,
          0,
        );
        if (after < before + count) continue;
        if (!portal && !nextProof.routes.some((r) => r.turns.includes(mirrorId))) continue;
        if (portal) b.holes = trial.holes;
        else b.bounces = trial.bounces;
        reserved.forEach((c) => free.delete(c));
        proof = nextProof;
        return true;
      }
      return false;
    }
    const chain = s.rules?.required ? Math.max(0, s.rules.min - fixed[3]) : 0;
    const roles = [...Array(m).fill('rubber'), ...Array(p - chain).fill('portal')];
    if (attempt % 2) roles.reverse();
    if (chain && !attach('portal', chain)) continue;
    if (!roles.every((role) => attach(role))) continue;
    // Preserved doubles and temporary paths through open portals can also
    // have a blocked alternative outside the winning journey.
    for (let left = woodLeft; left > 0; left--) {
      const choices = replay(b, true);
      const paths = choices.alternatives.filter(
        (c) => free.has(c) && !choices.routes.some((r) => r.path.includes(c)),
      );
      if (!paths.length) {
        failed = true;
        break;
      }
      const site = pick(paths);
      b.woodBlocks.push({ ...free.get(site), id: id(1000), w: 1, h: 1 });
      free.delete(site);
    }
    if (failed) continue;
    if (
      counts(b).some((n, i) => n !== s.quantities[i]) ||
      b.arrows.filter(curved).length !== fixedBends + bends
    )
      throw Error('Piece counts did not match.');
    const result = engine(b, null, null, s.rules, plan);
    if (!result.errors.length) return { b, seed, result };
    reason = result.errors[0];
  }
  throw Error(exhausted + reason);
}
self.onmessage = ({ data: q }) => {
  try {
    if (q.settings) {
      let made = 0,
        last;
      for (let k = 0; k < q.count + 3 && made < q.count; k++) {
        try {
          const item = candidate(q.settings, q.seed + k);
          postMessage({ item });
          made++;
        } catch (e) {
          last = e.message;
          if (!made && k >= 1) break;
        }
      }
      postMessage({
        done: true,
        error:
          made < q.count
            ? (made ? 'Generated ' + made + ' of ' + q.count + '. ' : '') + last
            : null,
      });
    } else postMessage(engine(q.board, null, q.path));
  } catch (e) {
    postMessage({ error: e.message, done: true });
  }
};
