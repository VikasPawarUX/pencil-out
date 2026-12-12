import * as THREE from '@three';
import { SceneManager } from '@original/render/sceneManager';
import { CameraController } from '@original/render/cameraController';
import { BoardRenderer } from '@original/render/boardRenderer';
import { CreatureView } from '@original/render/creatureView';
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
  for (const [index, theme] of THEMES.entries()) {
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
    const size = Math.ceil(span * 72);
    const pages = {};
    const entries = {};
    const atlas = document.createElement('canvas');
    atlas.width = 1024;
    atlas.height = 4096;
    const atlasContext = atlas.getContext('2d')!;
    let column = 0, row = 0, rowHeight = 0;
    camera.left = -span / 2;
    camera.right = span / 2;
    camera.top = span / 2;
    camera.bottom = -span / 2;
    camera.updateProjectionMatrix();
    scene.renderer.setDrawingBufferSize(size, size, 1);
    buffer.width = buffer.height = size;

    /** `base`: keep only the pixels that differ from it (an overlay). */
    function capture(name: string, base?: ImageData): ImageData {
      scene.render(camera);
      reader.clearRect(0, 0, size, size);
      reader.drawImage(canvas, 0, 0);
      const data = reader.getImageData(0, 0, size, size);
      const original = base ? new ImageData(new Uint8ClampedArray(data.data), size, size) : data;
      if (base) {
        for (let i = 0; i < data.data.length; i += 4) {
          if (data.data[i] === base.data[i] && data.data[i + 1] === base.data[i + 1] &&
            data.data[i + 2] === base.data[i + 2] && data.data[i + 3] === base.data[i + 3]) data.data[i + 3] = 0;
        }
        reader.putImageData(data, 0, 0);
      }
      let left = size, right = 0, top = size, bottom = 0;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (!data.data[(y * size + x) * 4 + 3]) continue;
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
      if (left === size) throw Error('Empty layer ' + name + ' on ' + level.level);
      left = Math.max(0, left - 2);
      top = Math.max(0, top - 2);
      const w = Math.min(size, right + 3) - left;
      const h = Math.min(size, bottom + 3) - top;
      if (column + w > atlas.width) {
        row += rowHeight + 2;
        rowHeight = 0;
        column = 0;
      }
      if (row + h > atlas.height) throw Error('Atlas exceeds height on ' + level.level);
      atlasContext.drawImage(buffer, left, top, w, h, column, row, w, h);
      entries[name] = [column, row, w, h, left - size * .5, top - size * .5];
      column += w + 2;
      rowHeight = Math.max(rowHeight, h);
      return original;
    }

    const board = new BoardRenderer();
    board.build(level.width, level.height, theme, level.boardMask);
    root.add(board.group);
    capture('board');
    root.remove(board.group);
    board.clear();
    for (const block of level.rubbers) {
      const view = OBSTACLE === 'rubber'
        ? new RubberView(block, level.width, level.height)
        : new WoodBlockView(block, level.width, level.height);
      root.add(view.group);
      capture((OBSTACLE === 'rubber' ? 'rubber-' : 'block-') + block.id);
      root.remove(view.group);
      view.dispose();
    }
    for (const [index, portal] of level.holes.entries()) {
      const view = new PencilHoleView(portal, level.width, level.height, index);
      root.add(view.group);
      capture('portal-' + index + '-open');
      view.setClosed(true).update(.31);
      capture('portal-' + index + '-closed');
      root.remove(view.group);
      view.dispose();
    }
    const pencils = new Map();
    for (const pencil of level.arrows) {
      const view = new CreatureView(pencil, level.width, level.height);
      pencils.set(pencil.id, view);
      root.add(view.group);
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
        view.setGhostOpacity(.2);
        capture('ghost-' + pencil.id);
      }
      root.remove(view.group);
    }
    for (const [a, b] of tapePairs(level.arrows)) {
      const first = pencils.get(a);
      const second = pencils.get(b);
      root.add(first.group, second.group);
      const tape = new TapeView(first, second, level.width, level.height);
      root.remove(first.group, second.group);
      root.add(tape.mesh);
      capture('tape-' + a);
      tape.dispose();
    }
    for (const view of pencils.values()) view.dispose();
    const trimmed = document.createElement('canvas');
    trimmed.width = atlas.width;
    trimmed.height = row + rowHeight;
    trimmed.getContext('2d')!.drawImage(atlas, 0, 0);
    pages['board-' + level.level] = trimmed.toDataURL();
    await emit({ level: level.level, span, size, entries, images: pages });
  }
  output.textContent = 'DONE';
}
void bake().catch(error => { output.textContent = 'ERROR: ' + (error.stack ?? error); });
