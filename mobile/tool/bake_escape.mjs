// Export actual CreatureView / EscapeAnim deformation from the original source.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readExport } from './chrome_export.mjs';

const original = resolve(process.argv[2] ?? '../web');
const chrome = process.env.PENCIL_OUT_CHROME ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const temp = await mkdtemp(join(tmpdir(), 'pencilout-escape-'));
try {
  const { rolldown } = await import(pathToFileURL(join(original, 'node_modules/rolldown/dist/index.mjs')));
  const input = join(temp, 'escape.ts');
  const source = await readFile(new URL('./escape_scene.ts', import.meta.url), 'utf8');
  await writeFile(input, source.replaceAll('@original/', original + '/src/').replaceAll(
    '@three', original + '/node_modules/three/build/three.module.js'));
  const bundle = await rolldown({ input });
  const { output: [{ code }] } = await bundle.generate({ format: 'iife' });
  await bundle.close();
  const html = join(temp, 'bake.html');
  await writeFile(html, '<!doctype html><canvas></canvas><pre></pre><script>' + code + '</script>');
  const { images, ...metadata } = JSON.parse(await readExport(chrome, temp, html, [
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  ]));
  const destination = 'assets/original/prototype';
  for (const [name, png] of Object.entries(images)) {
    await writeFile(join(destination, name + '.png'), Buffer.from(png.split(',')[1], 'base64'));
  }
  await writeFile(join(destination, 'escape.json'), JSON.stringify(metadata) + '\n');
} finally {
  await rm(temp, { recursive: true, force: true });
}
