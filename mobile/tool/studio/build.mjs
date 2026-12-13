import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
process.chdir(dirname(fileURLToPath(import.meta.url)));
const web = resolve(process.argv[2] || '../../../web');
const { rolldown } = await import(pathToFileURL(web + '/node_modules/rolldown/dist/index.mjs'));
const out = '../../build/studio';
await mkdir(out, { recursive: true });
execFileSync(
  process.env.DART || 'dart',
  ['compile', 'js', '-O2', '-o', out + '/engine.js', 'engine.dart'],
  { stdio: 'inherit' },
);
const bundle = await rolldown({
  input: 'scene.ts',
  resolve: {
    alias: { '@original': web + '/src', '@three': web + '/node_modules/three/build/three.module.js' },
  },
});
const {
  output: [{ code }],
} = await bundle.generate({ format: 'iife', minify: true });
await bundle.close();
const read = (p) => readFile(p, 'utf8');
const shared = await read('shared.js');
const logic = '\n;' + shared + (await read('worker.js'));
const worker = (await read(out + '/engine.js')) + logic;
const zip = web + '/node_modules/fflate';
const [license, fflate] = await Promise.all([read(zip + '/LICENSE'), read(zip + '/umd/index.js')]);
const soundNames = ['portal-in', 'portal-out', 'wobble', 'bump-0'];
const sounds = Object.fromEntries(
  await Promise.all(
    soundNames.map(async (name) => [
      name,
      'data:audio/wav;base64,' +
        (await readFile('../../assets/original/sfx/' + name + '.wav')).toString('base64'),
    ]),
  ),
);
import { readCampaign } from '../mobile_catalog.mjs';
const catalog = readCampaign();
const script = (code) => '<script>' + code.replaceAll('</script', '<\\/script') + '</script>';
await writeFile(
  out + '/index.html',
  (await read('index.html')).split('</body>')[0] +
    script('/*! ' + license + ' */\n' + fflate) +
    script('window.studioSounds=' + JSON.stringify(sounds) + ';') +
    script(code) +
    script(
      shared +
        ';const workerSource=' +
        JSON.stringify(worker) +
        ',catalog=' +
        catalog +
        ';\n' +
        (await read('studio.js')),
    ),
);
const destination = '../../design/studio';
await mkdir(destination, { recursive: true });
await writeFile(destination + '/index.html', (await read(out + '/index.html')) + '\n</body></html>');
console.log(resolve(destination + '/index.html'));
