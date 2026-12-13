import { mobileCatalog } from './mobile_catalog.mjs';
// Build-time only. Imports the game's existing renderers from its checkout.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const original = resolve(process.argv[2] ?? '../web');
const chrome = process.env.PENCIL_OUT_CHROME ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const temp = await mkdtemp(join(tmpdir(), 'pencilout-bake-'));
try {
  const { rolldown } = await import(pathToFileURL(join(original, 'node_modules/rolldown/dist/index.mjs')));
  const input = join(temp, 'bake.ts');
  const source = await readFile(new URL('./prototype_scene.ts', import.meta.url), 'utf8');
  await writeFile(input, source.replaceAll('@original/', original + '/src/').replaceAll(
    '@three', original + '/node_modules/three/build/three.module.js'));
  const bundle = await rolldown({ input, plugins: [mobileCatalog(original)] });
  const { output: [{ code }] } = await bundle.generate({ format: 'iife' });
  await bundle.close();
  const html = join(temp, 'bake.html');
  await writeFile(html, '<!doctype html><canvas></canvas><pre></pre><script>' + code + '</script>');
  const { stdout } = await run(chrome, [
    '--headless', '--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--user-data-dir=' + join(temp, 'profile'), '--dump-dom', pathToFileURL(html).href,
  ], { maxBuffer: 64 * 1024 * 1024, timeout: 90000 });
  const payload = stdout.match(/<pre>(.*?)<\/pre>/s)?.[1];
  if (!payload) throw new Error('Chrome did not export the scene');
  const result = JSON.parse(payload);
  if (result.error) throw new Error(result.error);
  for (const [name, png] of Object.entries(result)) {
    await writeFile(join('assets/original/prototype', name + '.png'), Buffer.from(png.split(',')[1], 'base64'));
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
