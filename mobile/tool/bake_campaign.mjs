// Export actual CreatureView / EscapeAnim deformation from the original source.
import { mkdtemp, readFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readExport } from './chrome_export.mjs';

const args = process.argv.slice(2);
const option = (name) => args.find((arg) => arg.startsWith('--' + name + '='))?.split('=')[1];
const original = resolve(args.find((arg) => !arg.startsWith('--')) ?? '../web');
// --obstacle=rubber bakes the original eraser instead of the wooden block;
// --levels=6,8 bakes only those levels; --out= writes somewhere else.
const obstacle = option('obstacle') ?? 'wood';
const only = (option('levels') ?? '').split(',').filter(Boolean).map(Number);
const chrome = process.env.PENCIL_OUT_CHROME ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const temp = await mkdtemp(join(tmpdir(), 'pencilout-campaign-'));
try {
  const { rolldown } = await import(pathToFileURL(join(original, 'node_modules/rolldown/dist/index.mjs')));
  const input = join(temp, 'escape.ts');
  const resolveImports = (source) => source.replaceAll('@original/', original + '/src/').replaceAll(
    '@three', original + '/node_modules/three/build/three.module.js');
  const source = await readFile(new URL('./campaign_scene.ts', import.meta.url), 'utf8');
  await writeFile(input, resolveImports(source)
    .replace('__OBSTACLE__', obstacle)
    .replace('__LEVELS__', JSON.stringify(only)));
  await writeFile(join(temp, 'wood_block.ts'),
    resolveImports(await readFile(new URL('./wood_block.ts', import.meta.url), 'utf8')));
  const bundle = await rolldown({ input });
  const { output: [{ code }] } = await bundle.generate({ format: 'iife' });
  await bundle.close();
  const html = join(temp, 'bake.html');
  await writeFile(html, '<!doctype html><canvas></canvas><pre></pre><script>' + code + '</script>');
  const destination = option('out') ?? 'assets/original/campaign';
  await mkdir(destination, { recursive: true });
  await readExport(chrome, temp, html, ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    async (chunk) => {
      const { images, ...metadata } = JSON.parse(chunk);
      for (const [name, png] of Object.entries(images)) {
        await writeFile(join(destination, name + '.png'), Buffer.from(png.split(',')[1], 'base64'));
      }
      if (metadata.level) {
        await writeFile(join(destination, 'board-' + metadata.level + '.json'), JSON.stringify(metadata));
        if (metadata.level % 10 === 0) console.log('Baked level ' + metadata.level);
      }
    });
} finally {
  await rm(temp, { recursive: true, force: true });
}
