import { mobileCatalog } from './mobile_catalog.mjs';
// Export actual CreatureView / EscapeAnim deformation from the original source.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readExport } from './chrome_export.mjs';

const args = process.argv.slice(2);
const option = (name) => args.find((arg) => arg.startsWith('--' + name + '='))?.split('=')[1];
const original = resolve(args.find((arg) => !arg.startsWith('--')) ?? '../web');
// --obstacle=rubber bakes the original eraser instead of the wooden block;
// --levels=6,8 bakes only those levels; --out= writes somewhere else.
// Detail atlases use lossless WebP. The offline encoder needs Python with Pillow.
const detail = args.includes('--pencils-only');
const prefix = detail ? 'pencils-' : 'board-';
const encode = promisify(execFile);
const encoder = fileURLToPath(new URL('./encode_pencil_atlas.py', import.meta.url));
const ppu = Number(option('ppu') ?? (detail ? 288 : 72));
if (!Number.isInteger(ppu) || ppu < 48 || ppu > 288) throw Error('Invalid --ppu');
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
    .replace('__LEVELS__', JSON.stringify(only))
    .replace('__DETAIL__', String(detail))
    .replace('__PPU__', String(ppu)));
  await writeFile(join(temp, 'wood_block.ts'),
    resolveImports(await readFile(new URL('./wood_block.ts', import.meta.url), 'utf8')));
  const bundle = await rolldown({ input, plugins: [mobileCatalog(original)] });
  const { output: [{ code }] } = await bundle.generate({ format: 'iife' });
  await bundle.close();
  const html = join(temp, 'bake.html');
  await writeFile(html, '<!doctype html><canvas></canvas><pre></pre><script>' + code + '</script>');
  const destination = option('out') ?? 'assets/original/level_art';
  await mkdir(destination, { recursive: true });
  const gpuFlags = args.includes('--native-gpu')
    ? ['--enable-gpu', '--use-angle=metal']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  await readExport(chrome, temp, html, gpuFlags,
    async (chunk) => {
      const { images, ...metadata } = JSON.parse(chunk);
      for (const [name, png] of Object.entries(images)) {
        const target = join(destination, name);
        const pngPath = detail ? join(temp, name + '.png') : target + '.png';
        await writeFile(pngPath, Buffer.from(png.split(',')[1], 'base64'));
        if (detail) {
          await encode('python3', [encoder, pngPath, target + '.webp']);
          await rm(pngPath);
        }
      }
      if (metadata.level) {
        await writeFile(join(destination, prefix + metadata.level + '.json'), JSON.stringify(metadata));
        if (metadata.level % 10 === 0) console.log('Baked level ' + metadata.level);
      }
    });
} finally {
  await rm(temp, { recursive: true, force: true, maxRetries: 3 });
}
