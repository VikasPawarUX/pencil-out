import { afterEach, expect, it, vi } from 'vitest';
import { SceneManager } from '../src/render/sceneManager';

function sceneAt(devicePixelRatio: number) {
  vi.stubGlobal('window', { devicePixelRatio });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  let pixelRatio = 1;
  const renderer = {
    getPixelRatio: () => pixelRatio,
    setPixelRatio: (ratio: number) => { pixelRatio = ratio; },
    setDrawingBufferSize: (_width: number, _height: number, ratio: number) => { pixelRatio = ratio; },
  };
  // Exercise the quality policy without needing to create a WebGL context.
  const scene = Object.assign(Object.create(SceneManager.prototype) as SceneManager, { renderer });
  return { scene, renderer };
}

afterEach(() => vi.unstubAllGlobals());

it('keeps compact 1× embeds supersampled', () => {
  const { scene, renderer } = sceneAt(1);
  scene.resize(390, 844);
  expect(renderer.getPixelRatio()).toBe(1.5);
});

it('limits sustained motion to a crisp mobile floor and restores 3× on settle', () => {
  const { scene, renderer } = sceneAt(3);
  scene.resize(390, 844);
  expect(renderer.getPixelRatio()).toBe(3);
  for (let i = 1; i <= 120; i++) scene.updateQuality(true, 1 / 30, i / 30);
  expect(renderer.getPixelRatio()).toBe(2);
  expect(scene.updateQuality(false, 1 / 60, 4.2)).toBe(false);
  expect(scene.updateQuality(false, 1 / 60, 4.7)).toBe(true);
  expect(renderer.getPixelRatio()).toBe(3);
});
