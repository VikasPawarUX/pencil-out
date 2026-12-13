import * as THREE from '@three';
import { SceneManager } from '@original/render/sceneManager';
import { CameraController } from '@original/render/cameraController';
import { BoardRenderer } from '@original/render/boardRenderer';
import { CreatureView, INACTIVE_GHOST_OPACITY } from '@original/render/creatureView';
import { PencilHoleView } from '@original/render/pencilHoles';
import { RubberView, TapeView, tapePairs } from '@original/render/specialViews';
import { DeskScene } from '@original/render/deskScene';
import { WoodBlockView } from './wood_block';
import { THEMES, themeIndexForLevel } from '@original/config';
import levels from '@original/levels/curatedLevels.json';

const canvas = document.querySelector('canvas')!;

/**
 * Board obstacles: 'wood' (the game's wooden blocks, layer `block-<id>`), or
 * 'rubber' (the source's original eraser, layer `rubber-<id>`), kept for the
 * coming Bouncy Rubber. Set by bake_campaign.mjs (`--obstacle=`).
 */
const OBSTACLE = '__OBSTACLE__' as 'wood' | 'rubber';
/** Only these levels (empty: all), for quick look-dev bakes. */
const ONLY: number[] = JSON.parse('__LEVELS__');
const DETAIL = '__DETAIL__' === 'true';
const PPU = Number('__PPU__');
/** Detail sprite grid: a quarter cell (72 px at 288). */
const GRID = DETAIL ? PPU / 4 : 1;
if (!Number.isInteger(GRID)) throw Error('Detail density must be a multiple of 4');
const up = (n: number) => Math.ceil(n / GRID) * GRID;
const down = (n: number) => Math.floor(n / GRID) * GRID;
const output = document.querySelector('pre')!;

async function emit(value: object) {
  output.textContent = JSON.stringify(value);
  while (output.textContent) await new Promise(resolve => setTimeout(resolve, 25));
}

async function bake() {
  const scene = new SceneManager(canvas);
  const root = new THREE.Group();
  root.rotation.y = .035;
  scene.scene.add(root);
  const camera = new CameraController().camera;
  const buffer = document.createElement('canvas');
  const reader = buffer.getContext('2d', { willReadFrequently: true })!;
  const desk = new DeskScene();
  for (const [index, theme] of (DETAIL ? [] : THEMES).entries()) {
    const images = {};
    desk.setTheme(theme.kind);
    for (const [name, w, h] of [['portrait', 390, 844], ['landscape', 844, 390]] as const) {
      const frame = new CameraController();
      frame.fit(6, 6, w, h, { top: w <= 420 ? 100 : 110, bottom: w <= 420 ? 94 : 102, sides: 0 },
        true, { pencils: 8, compact: false, rotation: root.rotation.y });
      scene.renderer.setDrawingBufferSize(w, h, 1.5);
      desk.layout(frame, w, h);
      scene.setBackdrop(desk.bakeIfDirty(scene.renderer)!);
      scene.render(frame.camera);
      images['desk-' + index + '-' + name] = canvas.toDataURL();
    }
    await emit({ images });
  }
  scene.scene.background = null;

  for (const level of levels) {
    if (ONLY.length && !ONLY.includes(level.level)) continue;
    const theme = THEMES[themeIndexForLevel(level.level)].kind;
    const span = Math.max(level.width, level.height) + 2.6;
    const size = Math.ceil(span * PPU);
    const pages = {};
    const entries = {};
    const atlas = document.createElement('canvas');
    // Detail sprites sit on a quarter-cell grid (GRID px): positions, sizes
    // and offsets from the board centre are all multiples of it, so a decode
    // at any multiple of 4 px per cell keeps every sprite edge on a whole
    // pixel and the app can draw them 1:1 (see BoardFrame.cellQuantum).
    atlas.width = DETAIL ? GRID * Math.floor(4096 / GRID) : Math.min(4096, 2 ** Math.ceil(Math.log2(Math.max(1024, size + 4))));
    atlas.height = 4096;
    const atlasContext = atlas.getContext('2d')!;
    let column = 0, row = 0, rowHeight = 0;
    const pieces: { name: string; piece: HTMLCanvasElement; w: number; h: number; x: number; y: number }[] = [];
    camera.left = -span / 2;
    camera.right = span / 2;
    camera.top = span / 2;
    camera.bottom = -span / 2;
    camera.updateProjectionMatrix();
    scene.renderer.setDrawingBufferSize(size, size, 1);
    buffer.width = buffer.height = size;

    let renderWidth = size, renderHeight = size;
    let originX = -size / 2, originY = -size / 2;
    // Detail renders use exactly PPU pixels per cell (the full-board render's
    // `size` is rounded up, so its density is a hair above), which keeps the
    // quarter-cell grid exact in the app.
    const density = DETAIL ? PPU : size / span;

    function framePencil(cells) {
      const tilt = 27 * Math.PI / 180;
      const bounds = cells.map(({ x, y }) => {
        const point = new THREE.Vector3(x - (level.width - 1) / 2, 0, y - (level.height - 1) / 2)
          .applyQuaternion(root.quaternion);
        return [point.x, point.z * Math.cos(tilt)];
      });
      originX = down(Math.floor((Math.min(...bounds.map(p => p[0])) - .86) * density));
      originY = down(Math.floor((Math.min(...bounds.map(p => p[1])) - .95) * density));
      renderWidth = up(Math.ceil((Math.max(...bounds.map(p => p[0])) + .88) * density)) - originX;
      renderHeight = up(Math.ceil((Math.max(...bounds.map(p => p[1])) + .92) * density)) - originY;
      camera.left = originX / density;
      camera.right = (originX + renderWidth) / density;
      camera.top = -originY / density;
      camera.bottom = -(originY + renderHeight) / density;
      camera.updateProjectionMatrix();
      scene.renderer.setDrawingBufferSize(renderWidth, renderHeight, 1);
      buffer.width = renderWidth;
      buffer.height = renderHeight;
    }

    /** `base`: keep only the pixels that differ from it (an overlay). */
    function capture(name: string, base?: ImageData): ImageData {
      scene.render(camera);
      reader.clearRect(0, 0, renderWidth, renderHeight);
      reader.drawImage(canvas, 0, 0);
      const data = reader.getImageData(0, 0, renderWidth, renderHeight);
      const original = base ? new ImageData(new Uint8ClampedArray(data.data), renderWidth, renderHeight) : data;
      if (base) {
        for (let i = 0; i < data.data.length; i += 4) {
          if (data.data[i] === base.data[i] && data.data[i + 1] === base.data[i + 1] &&
            data.data[i + 2] === base.data[i + 2] && data.data[i + 3] === base.data[i + 3]) data.data[i + 3] = 0;
        }
        reader.putImageData(data, 0, 0);
      }
      let left = renderWidth, right = 0, top = renderHeight, bottom = 0;
      for (let y = 0; y < renderHeight; y++) {
        for (let x = 0; x < renderWidth; x++) {
          if (!data.data[(y * renderWidth + x) * 4 + 3]) continue;
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
      if (left === renderWidth) throw Error('Empty layer ' + name + ' on ' + level.level);
      left = down(Math.max(0, left - 2));
      top = down(Math.max(0, top - 2));
      const w = up(Math.min(renderWidth, right + 3) - left);
      const h = up(Math.min(renderHeight, bottom + 3) - top);
      if (DETAIL && (originX % GRID || originY % GRID || left + w > renderWidth || top + h > renderHeight)) {
        throw Error('Detail layer ' + name + ' is off the grid on ' + level.level);
      }
      if (DETAIL) {
        // Packed at the end, tallest first; every crop keeps a clear margin.
        const piece = document.createElement('canvas');
        piece.width = w;
        piece.height = h;
        piece.getContext('2d')!.drawImage(buffer, left, top, w, h, 0, 0, w, h);
        pieces.push({ name, piece, w, h, x: left + originX, y: top + originY });
        return original;
      }
      if (column + w > atlas.width) {
        row += rowHeight + 2;
        rowHeight = 0;
        column = 0;
      }
      if (row + h > atlas.height) throw Error('Atlas exceeds height on ' + level.level);
      atlasContext.drawImage(buffer, left, top, w, h, column, row, w, h);
      entries[name] = [column, row, w, h, left + originX, top + originY];
      column += w + 2;
      rowHeight = Math.max(rowHeight, h);
      return original;
    }

    if (!DETAIL) {
      const board = new BoardRenderer();
      board.build(level.width, level.height, theme, level.boardMask);
      root.add(board.group);
      capture('board');
      root.remove(board.group);
      board.clear();
    }
    // Obstacles, holes and tape sit right next to the pencils, so the detail
    // atlas carries them too, each framed on its own cells.
    for (const block of level.rubbers) {
      if (DETAIL) {
        const cells = [];
        for (let y = block.y; y < block.y + block.h; y++) {
          for (let x = block.x; x < block.x + block.w; x++) cells.push({ x, y });
        }
        framePencil(cells);
      }
      const view = OBSTACLE === 'rubber'
        ? new RubberView(block, level.width, level.height)
        : new WoodBlockView(block, level.width, level.height);
      root.add(view.group);
      capture((OBSTACLE === 'rubber' ? 'rubber-' : 'block-') + block.id);
      root.remove(view.group);
      view.dispose();
    }
    for (const [index, portal] of level.holes.entries()) {
      if (DETAIL) framePencil([portal.entrance, portal.exit]);
      const view = new PencilHoleView(portal, level.width, level.height, index);
      root.add(view.group);
      capture('portal-' + index + '-open');
      view.setClosed(true).update(.31);
      capture('portal-' + index + '-closed');
      root.remove(view.group);
      view.dispose();
    }
    // Bouncy rubbers (layer `bounce-<id>`): the source's eraser, laid
    // diagonally across its cell along the way it turns a pencil ('/' or '\\').
    for (const rubber of (level as { bounces?: { id: number; x: number; y: number; orientation: string }[] }).bounces ?? []) {
      if (DETAIL) framePencil([{ x: rubber.x, y: rubber.y }]);
      const view = new RubberView({ id: rubber.id, x: rubber.x, y: rubber.y, w: 1.22, h: .58 }, level.width, level.height);
      // RubberView centres a w x h block from (x, y); recentre it on the cell.
      view.group.position.x -= .11;
      view.group.position.z += .21;
      view.group.rotation.y = rubber.orientation === '/' ? Math.PI / 4 : -Math.PI / 4;
      root.add(view.group);
      capture('bounce-' + rubber.id);
      root.remove(view.group);
      view.dispose();
    }
    const pencils = new Map();
    for (const pencil of level.arrows) {
      const view = new CreatureView(pencil, level.width, level.height);
      pencils.set(pencil.id, view);
      root.add(view.group);
      if (DETAIL) framePencil(pencil.cells);
      // CreatureView starts linked pencils in their inactive ghost state.
      // Capture the awake state, including its expression overlays.
      view.setGhostOpacity(1);
      const normal = capture('pencil-' + pencil.id);
      // The blocker's angry face (hitBlocker): only the changed face pixels.
      const face = view as unknown as { setFrame(f: string): void; look: string };
      face.setFrame('angry');
      capture('angry-' + pencil.id, normal);
      // Idle life (updateIdle): the blink and the glance ahead ('center').
      face.setFrame('blink');
      capture('blink-' + pencil.id, normal);
      face.setFrame('center');
      capture('center-' + pencil.id, normal);
      face.setFrame(face.look);
      if (pencil.ghostFrom !== undefined) {
        view.setGhostOpacity(INACTIVE_GHOST_OPACITY);
        capture('ghost-' + pencil.id);
      }
      root.remove(view.group);
    }
    for (const [a, b] of tapePairs(level.arrows)) {
      const first = pencils.get(a);
      const second = pencils.get(b);
      if (DETAIL) framePencil([...first.def.cells, ...second.def.cells]);
      root.add(first.group, second.group);
      const tape = new TapeView(first, second, level.width, level.height);
      root.remove(first.group, second.group);
      root.add(tape.mesh);
      capture('tape-' + a);
      tape.dispose();
    }
    for (const view of pencils.values()) view.dispose();
    if (DETAIL) {
      pieces.sort((a, b) => b.h - a.h || b.w - a.w);
      for (const { name, piece, w, h, x, y } of pieces) {
        if (column + w > atlas.width) {
          row += rowHeight;
          rowHeight = 0;
          column = 0;
        }
        if (row + h > atlas.height) throw Error('Atlas exceeds height on ' + level.level);
        atlasContext.drawImage(piece, column, row);
        entries[name] = [column, row, w, h, x, y];
        column += w;
        rowHeight = Math.max(rowHeight, h);
      }
    }
    const trimmed = document.createElement('canvas');
    trimmed.width = atlas.width;
    trimmed.height = up(row + rowHeight);
    trimmed.getContext('2d')!.drawImage(atlas, 0, 0);
    pages[(DETAIL ? 'pencils-' : 'board-') + level.level] = trimmed.toDataURL();
    await emit({ level: level.level, span, size: DETAIL ? span * PPU : size, entries, images: pages });
  }
  output.textContent = 'DONE';
}
void bake().catch(error => { output.textContent = 'ERROR: ' + (error.stack ?? error); });
