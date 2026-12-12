// Render the original Web Audio score into mono PCM at development time.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readExport } from './chrome_export.mjs';

const original = resolve(process.argv[2] ?? '../web');
const chrome = process.env.PENCIL_OUT_CHROME ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const temp = await mkdtemp(join(tmpdir(), 'pencilout-music-'));
try {
  const { rolldown } = await import(pathToFileURL(join(original, 'node_modules/rolldown/dist/index.mjs')));
  const manager = await readFile(join(original, 'src/audio/audioManager.ts'), 'utf8');
  const input = join(temp, 'music.ts');
  // Keep unlock's original audio graph and initialize it on an offline clock;
  // schedule the original score against that clock for two whole repetitions.
  await writeFile(input, manager.replace('export class AudioManager', 'class AudioManager').replace(/    if \(!this\.ctx\) \{[\s\S]*?const ctx = new AC\(\);/, `    if (!this.ctx) {
      const ctx = offline as unknown as AudioContext;`)
    .replace('      this.startMusic();', '      renderScore(this);')
    .replace("    if (this.ctx.state === 'suspended' && !this.suspendedByAd && !this.hidden) void this.ctx.resume();", '') + `
window.addEventListener('error', (event) => {
  document.querySelector('pre')!.textContent = 'ERROR: ' + event.message;
});
window.addEventListener('unhandledrejection', (event) => {
  document.querySelector('pre')!.textContent = 'ERROR: ' + event.reason;
});
const sampleRate = 44100;
const scoreLength = EIGHTH * 8 * TUNE.length;
const offline = new OfflineAudioContext(1, Math.round((0.4 + scoreLength * 2) * sampleRate), sampleRate);
function renderScore(manager: AudioManager) {
  let time = 0.4;
  for (let step = 0; step < TUNE.length * 8 * 2; step++) {
    manager['playStep'](step, time);
    time += EIGHTH * (step % 2 === 0 ? 1 + SWING : 1 - SWING);
  }
}
let seed = 12345;
Math.random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
new AudioManager().unlock();
void offline.startRendering().then((rendered) => {
  const samples = rendered.getChannelData(0);
  const bytes = new Uint8Array(samples.length * 2);
  const data = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) {
    data.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
  }
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 24576) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 24576)));
  }
  document.querySelector('pre')!.textContent = btoa(chunks.join(''));
});
`);
  const bundle = await rolldown({ input });
  const { output: [{ code }] } = await bundle.generate({ format: 'iife' });
  await bundle.close();
  const html = join(temp, 'bake.html');
  await writeFile(html, '<!doctype html><pre></pre><script>' + code + '</script>');
  const payload = await readExport(chrome, temp, html);
  const pcm = Buffer.from(payload ?? '', 'base64');
  const expectedBytes = 7091280;
  if (pcm.length !== expectedBytes) {
    throw new Error(`Expected ${expectedBytes} PCM bytes, got ${pcm.length}`);
  }
  await writeFile('assets/original/music.pcm', pcm);
} finally {
  await rm(temp, { recursive: true, force: true });
}
