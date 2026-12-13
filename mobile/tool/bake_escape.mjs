import { mobileCatalog } from './mobile_catalog.mjs';
// Export actual CreatureView / EscapeAnim deformation from the original source.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readExport } from './chrome_export.mjs';

const original = resolve(process.argv[2] ?? '../web');
const chrome = process.env.PENCIL_OUT_CHROME ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const encode = promisify(execFile);
const encoder = fileURLToPath(new URL('./encode_pencil_atlas.py', import.meta.url));
const temp = await mkdtemp(join(tmpdir(), 'pencilout-escape-'));
try {
  const { rolldown } = await import(pathToFileURL(join(original, 'node_modules/rolldown/dist/index.mjs')));
  const input = join(temp, 'escape.ts');
  const source = await readFile(new URL('./escape_scene.ts', import.meta.url), 'utf8');
  await writeFile(input, source.replaceAll('@original/', original + '/src/').replaceAll(
    '@three', original + '/node_modules/three/build/three.module.js'));
  const bundle = await rolldown({ input, plugins: [mobileCatalog(original)] });
  const { output: [{ code }] } = await bundle.generate({ format: 'iife' });
  await bundle.close();
  const html = join(temp, 'bake.html');
  await writeFile(html, '<!doctype html><canvas></canvas><pre></pre><script>' + code + '</script>');
  const gpuFlags = process.env.PENCIL_OUT_NATIVE_GPU === '1'
    ? ['--enable-gpu', '--use-angle=metal']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  const { images, ...metadata } = JSON.parse(await readExport(chrome, temp, html, gpuFlags));
  const destination = process.env.PENCIL_OUT_ESCAPE_OUTPUT ?? 'assets/original/prototype';
  await mkdir(destination, { recursive: true });
  for (const [name, png] of Object.entries(images)) {
    const input = join(temp, name + '.png');
    await writeFile(input, Buffer.from(png.split(',')[1], 'base64'));
    await encode('python3', [encoder, input, join(destination, name + '.webp')]);
  }
  await writeFile(join(destination, 'escape.json'), JSON.stringify({ ...metadata, extension: 'webp' }) + '\n');
} finally {
  await rm(temp, { recursive: true, force: true });
}
