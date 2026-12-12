import * as THREE from '@three';
import { SceneManager } from '@original/render/sceneManager';
import { BoardRenderer } from '@original/render/boardRenderer';
import { CameraController } from '@original/render/cameraController';
import { CreatureView } from '@original/render/creatureView';
import { DeskScene } from '@original/render/deskScene';
import { LANGUAGES } from '@original/i18n/index';
import levels from '@original/levels/curatedLevels.json';

const canvas = document.querySelector('canvas')!;
const output = document.querySelector('pre')!;

async function bake() {
  try {
    const level = levels[0];
    const { width, height, arrows } = level;
    const scene = new SceneManager(canvas);
    const board = new BoardRenderer();
    board.build(width, height);
    const root = new THREE.Group();
    root.rotation.y = 0.035;
    root.add(board.group);
    scene.scene.add(root);
    const views = arrows.map((arrow) => new CreatureView(arrow, width, height));
    const result: Record<string, string> = {};
    const capture = (name: string, camera: THREE.Camera) => {
      scene.render(camera);
      result[name] = canvas.toDataURL();
    };
    // The blocker's angry face (hitBlocker): only the pixels that change.
    const reader = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const pixels = (camera: THREE.Camera) => {
      scene.render(camera);
      reader.canvas.width = canvas.width;
      reader.canvas.height = canvas.height;
      reader.clearRect(0, 0, canvas.width, canvas.height);
      reader.drawImage(canvas, 0, 0);
      return reader.getImageData(0, 0, canvas.width, canvas.height);
    };
    const captureAngry = (name: string, view: CreatureView, camera: THREE.Camera, frame = 'angry') => {
      const face = view as unknown as { setFrame(f: string): void; look: string };
      const normal = pixels(camera);
      face.setFrame(frame);
      const angry = pixels(camera);
      face.setFrame(face.look);
      for (let i = 0; i < angry.data.length; i += 4) {
        if (angry.data[i] === normal.data[i] && angry.data[i + 1] === normal.data[i + 1] &&
          angry.data[i + 2] === normal.data[i + 2] && angry.data[i + 3] === normal.data[i + 3]) angry.data[i + 3] = 0;
      }
      reader.putImageData(angry, 0, 0);
      result[name] = reader.canvas.toDataURL();
    };

    // Six projected world units on each axis, at 180 pixels per unit.
    const camera = new CameraController();
    const tileCamera = camera.camera;
    tileCamera.left = tileCamera.bottom = -3;
    tileCamera.right = tileCamera.top = 3;
    tileCamera.updateProjectionMatrix();
    scene.renderer.setDrawingBufferSize(1080, 1080, 1);
    capture('board', tileCamera);
    board.group.visible = false;
    for (const view of views) {
      root.add(view.group);
      capture('pencil-' + view.def.id, tileCamera);
      captureAngry('angry-pencil-' + view.def.id, view, tileCamera);
      // Idle life (updateIdle): the blink and the glance ahead ('center').
      captureAngry('blink-pencil-' + view.def.id, view, tileCamera, 'blink');
      captureAngry('center-pencil-' + view.def.id, view, tileCamera, 'center');
      root.remove(view.group);
    }

    // Level 2 shares Level 1's unmasked 4×4 notebook and desk.
    const next = levels[1];
    for (const arrow of next.arrows) {
      const view = new CreatureView(arrow, next.width, next.height);
      root.add(view.group);
      capture('level-2-pencil-' + view.def.id, tileCamera);
      captureAngry('level-2-angry-pencil-' + view.def.id, view, tileCamera);
      captureAngry('level-2-blink-pencil-' + view.def.id, view, tileCamera, 'blink');
      captureAngry('level-2-center-pencil-' + view.def.id, view, tileCamera, 'center');
      root.remove(view.group);
      view.dispose();
    }

    // Bake the source desk at both viewport orientations. Flutter chooses by
    // aspect ratio and crops proportionally.
    const desk = new DeskScene();
    for (const [name, w, h] of [['portrait', 390, 844], ['landscape', 844, 390]] as const) {
      const framing = new CameraController();
      framing.fit(width, height, w, h, { top: w <= 420 ? 100 : 110, bottom: w <= 420 ? 94 : 102, sides: 0 }, true,
        { pencils: arrows.length, rotation: root.rotation.y, compact: false });
      scene.renderer.setDrawingBufferSize(w, h, 2);
      desk.layout(framing, w, h);
      scene.setBackdrop(desk.bakeIfDirty(scene.renderer)!);
      capture('desk-' + name, framing.camera);
    }
    const flag = document.createElement('canvas');
    flag.width = 90;
    flag.height = 60;
    const graphics = flag.getContext('2d')!;
    for (const language of LANGUAGES) {
      const image = new Image();
      image.src = 'data:image/svg+xml,' + encodeURIComponent(
        language.flag.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '),
      );
      await image.decode();
      graphics.clearRect(0, 0, flag.width, flag.height);
      graphics.drawImage(image, 0, 0, flag.width, flag.height);
      result['flag-' + language.code] = flag.toDataURL();
    }
    output.textContent = JSON.stringify(result);
  } catch (error) {
    output.textContent = JSON.stringify({ error: String(error) + '\n' + (error as Error).stack });
  }

}
void bake();
