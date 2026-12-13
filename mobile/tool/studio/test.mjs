import { readExport } from '../chrome_export.mjs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const dir = await mkdtemp('/tmp/studio-test-');
const page = await readFile(resolve('design/studio/index.html'), 'utf8');
async function smoke() {
  const wait = async (f) => {
    for (let i = 0; i < 500; i++) {
      if (f()) return;
      await new Promise((r) => setTimeout(r, 30));
    }
    throw Error('Timeout: ' + f + ' ' + $('message').textContent + ' ' + $('notice').textContent);
  };
  const assert = (ok, msg) => {
    if (!ok) throw Error(msg);
  };
  await wait(() => productionOK);
  const before = JSON.stringify(board);
  start();
  await wait(() => frame);
  while (frame.hint) await play(frame.hint);
  assert(!frame.live.length, 'play');
  edit();
  assert(JSON.stringify(board) === before, 'play mutated draft');
  await wait(() => productionOK);
  save();
  library();
  assert(records.length === 1, 'save');
  $('modal').close();
  assert(!document.querySelector('#tools,#kind,#layers,#notes,#routes'), 'removed panels');
  openBoard({
    width: 5,
    height: 5,
    arrows: [
      {
        id: 0,
        dir: 2,
        color: 1,
        cells: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
        ],
      },
    ],
  });
  await wait(() => productionOK);
  place(null, board.arrows[0], false);
  duplicate();
  await wait(() => analysis);
  assert(!productionOK, 'overlap');
  $('undo').click();
  await wait(() => productionOK);
  $('redo').click();
  await wait(() => analysis);
  $('undo').click();
  await wait(() => productionOK);
  const short = { width: 4, height: 4, arrows: [
    { id: 7, double: true, color: 5, dir: 2, cells: [{ x: 1, y: 0 }, { x: 1, y: 1 }] },
  ] };
  openBoard(short);
  await wait(() => analysis);
  assert(!productionOK && $('export').disabled && $('status').textContent.includes('3 cells'), 'spacing validation');
  place(null, board.arrows[0], false);
  duplicate();
  assert(board.arrows.length === 1 && board.arrows[0].cells.length === 2, 'no duplicate or resizing');
  let rejected = false;
  try { output(short, 3); } catch (error) { rejected = error.message.includes('3 cells'); }
  assert(rejected, 'invalid production JSON rejected');
  openBoard(catalog[0]);
  await wait(() => productionOK);
  const requested = [5, 1, 0, 2, 0, 0, 0];
  requested.forEach((n, i) => ($('qty' + i).value = n));
  updateOptions();
  $('generate').click();
  await wait(() => !generator);
  assert(batch.length === 5, 'generation ' + $('notice').textContent);
  assert($('tray').firstChild.classList.contains('active'), 'automatic preview');
  for (const card of $('tray').children) {
    card.click();
    await wait(() => productionOK);
    assert(counts(board).join() === requested.join(), 'exact quantities');
    assert(
      board.arrows.filter(
        (a) => a.cells.some((c) => c.x !== a.cells[0].x) && a.cells.some((c) => c.y !== a.cells[0].y),
      ).length === 3,
      'balanced mix',
    );
  }
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
  await wait(() => productionOK);
  assert(activeCard === $('tray').children[3], 'keyboard browsing');
  $('save').click();
  $('phase').value = 'Approved';
  $('saveDialog').querySelector('form').requestSubmit();
  assert(!$('saveDialog').open, 'save dialog');
  library(true);
  assert(document.querySelectorAll('.record').length === 1, 'campaign');
  $('modal').close();
  const generated = clone(board);
  let exported;
  download = (data) => {
    exported = JSON.parse(JSON.stringify(data));
  };
  await exportRows(records.filter(approved), true, true);
  assert(exported.length === 1 && exported[0].level === 1 && !exported[0].notes, 'campaign export');
  const f = new DataTransfer();
  f.items.add(new File([JSON.stringify(exported[0])], 'test.json'));
  $('file').files = f.files;
  await $('file').onchange();
  await wait(() => productionOK);
  assert(JSON.stringify(board.arrows) === JSON.stringify(generated.arrows), 'import round trip');
  openBoard(catalog.at(-1));
  await wait(() => productionOK);
  start();
  const blocked = Object.keys(frame.moves).find((k) => frame.moves[k].outcome === 'blocked');
  if (blocked) {
    for (let i = 0; i < 3; i++) await play(blocked);
    assert(hearts === 0, 'failure');
    start();
    await wait(() => frame);
    assert(hearts === 3, 'restart');
  }
  while (frame.hint) await play(frame.hint);
  assert(!frame.live.length, 'advanced play');
  edit();
  openBoard({
    width: 4,
    height: 4,
    arrows: [
      {
        id: 0,
        color: 1,
        dir: 1,
        cells: [
          { x: 0, y: 0 },
          { x: 0, y: 1 },
          { x: 1, y: 1 },
        ],
      },
    ],
    bounces: [{ id: 1000, x: 2, y: 1, orientation: '/' }],
  });
  await wait(() => analysis);
  assert(productionOK && frame.moves['0H'].members[0].turns.length === 1, 'curved bounce');
  const pair = (x, y, u, v) => ({ entrance: { x, y }, exit: { x: u, y: v } });
  const chain = {
    width: 6,
    height: 6,
    arrows: clone(board.arrows),
    holes: [pair(2, 1, 0, 4), pair(2, 2, 4, 5)],
    bounces: [{ id: 2000, x: 2, y: 4, orientation: '/' }],
  };
  openBoard(chain);
  await wait(() => productionOK);
  assert(frame.moves['0H'].members[0].portals.length === 2, 'chain');
  const names = [];
  download = (b, name) => {
    names.push(name);
    exported = b;
  };
  for (const n of [1, 9, 10, 93, 100]) {
    $('number').value = n;
    $('export').click();
    assert(
      exported.level === n && names.at(-1) === 'Level_' + String(n).padStart(2, '0') + '.json',
      'filename',
    );
  }
  for (const n of ['', 0, 101, 1.5]) {
    $('number').value = n;
    $('export').click();
  }
  assert(names.length === 5, 'number bounds');
  const payload = exported;
  const selected = [
    { number: 1, b: board },
    { number: 93, b: board },
  ];
  await exportRows(selected, false);
  const zip = fflate.unzipSync(new Uint8Array(await exported.arrayBuffer()));
  assert(Object.keys(zip).join() === 'Level_01.json,Level_93.json', 'zip');
  const old = window.alert;
  let warning;
  window.alert = (t) => (warning = t);
  await exportRows([selected[0], selected[0]], false);
  window.alert = old;
  assert(warning.includes('Duplicate'), 'duplicate');
  start();
  await play('0H');
  assert(!frame.live.length, 'chained play');
  edit();
  openBoard({
    ...chain,
    arrows: chain.arrows.concat([
      {
        id: 1,
        color: 2,
        dir: 1,
        cells: [
          { x: 4, y: 3 },
          { x: 5, y: 3 },
        ],
      },
    ]),
  });
  await wait(() => productionOK);
  start();
  await play('0H');
  assert(hearts === 2 && frame.live.length === 2, 'late blocker');
  await play('1H');
  await play('0H');
  assert(!frame.live.length, 'retry');
  return JSON.stringify(payload);
}
await writeFile(
  dir + '/test.html',
  page.replace(
    '<header>',
    `<pre hidden></pre><script>location.hash='test';window.onerror=(m,s,l,c,e)=>document.querySelector('pre').textContent='ERROR: '+(e?.stack||m)</script><header>`,
  ) +
    `<script>(${smoke})().then(s=>document.querySelector('pre').textContent=s).catch(e=>document.querySelector('pre').textContent='ERROR: '+e.stack)</script>`,
);
const payload = await readExport(
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  dir,
  dir + '/test.html',
  ['--enable-unsafe-swiftshader', '--window-size=1440,960'],
);
await writeFile('build/studio/Level_100.json', payload);
console.log(
  'PASS Chrome studio workflow, chained animation, late blocker, numbered files, ZIP and round trip',
);
