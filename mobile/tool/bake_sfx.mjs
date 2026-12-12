// Render every original Web Audio sound effect into a WAV asset at development time.
// Each effect runs through the source AudioManager's own voices and bus
// (sfx gain, master, compressor) on its own offline clock.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readExport } from './chrome_export.mjs';

const original = resolve(process.argv[2] ?? '../web');
const chrome = process.env.PENCIL_OUT_CHROME ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const temp = await mkdtemp(join(tmpdir(), 'pencilout-sfx-'));
const destination = 'assets/original/sfx';
try {
  const { rolldown } = await import(pathToFileURL(join(original, 'node_modules/rolldown/dist/index.mjs')));
  const manager = await readFile(join(original, 'src/audio/audioManager.ts'), 'utf8');
  const input = join(temp, 'sfx.ts');
  await writeFile(input, manager.replace('export class AudioManager', 'class AudioManager').replace(/    if \(!this\.ctx\) \{[\s\S]*?const ctx = new AC\(\);/, `    if (!this.ctx) {
      const ctx = offline as unknown as AudioContext;`)
    .replace('      this.startMusic();', '')
    .replace("    if (this.ctx.state === 'suspended' && !this.suspendedByAd && !this.hidden) void this.ctx.resume();", '') + `
window.addEventListener('error', (event) => {
  document.querySelector('pre')!.textContent = 'ERROR: ' + event.message;
});
window.addEventListener('unhandledrejection', (event) => {
  document.querySelector('pre')!.textContent = 'ERROR: ' + event.reason;
});
const sampleRate = 44100;
let offline: OfflineAudioContext;
let seed = 2024;
Math.random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
type Play = (audio: AudioManager) => void;
const effects: [string, Play][] = [
  ['tap', (a) => a.tap()],
  ['poof', (a) => a.poof()],
  ['ghost', (a) => a.ghostActivate()],
  ['portal-in', (a) => a.portalIn()],
  ['portal-out', (a) => a.portalOut()],
  ['wobble', (a) => a.wobble()],
  ['heart-lost', (a) => a.heartLost()],
  ['click', (a) => a.click()],
  ['panel-open', (a) => a.uiPanel(true)],
  ['panel-close', (a) => a.uiPanel(false)],
  ['select-on', (a) => a.uiSelect(true)],
  ['select-off', (a) => a.uiSelect(false)],
  ['hint', (a) => a.hint()],
  ['board-away', (a) => a.boardAway()],
  ['complete', (a) => a.complete()],
  ['popper', (a) => a.popper()],
  ['fail', (a) => a.fail()],
];
for (let step = 0; step <= 6; step++) effects.push(['spawn-' + step, (a) => a.spawn(step, 7)]);
// voiceStep(color) for colours 0..4 is 0, 2, 1, 3, 4: one colour per scale step.
const colorForStep = [0, 2, 1, 3, 4];
for (let combo = 0; combo <= 6; combo++) {
  for (let step = 0; step <= 4; step++) {
    effects.push(['escape-' + combo + '-' + step, (a) => a.escape(combo, colorForStep[step])]);
  }
}
for (let color = 0; color < 8; color++) effects.push(['bump-' + color, (a) => a.bump(color)]);

function encode(samples: Float32Array): string {
  let end = samples.length;
  while (end > 0 && Math.abs(samples[end - 1]) < 0.0002) end--;
  end = Math.min(samples.length, end + Math.round(sampleRate * 0.01));
  const bytes = new Uint8Array(44 + end * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + end * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, end * 2, true);
  for (let i = 0; i < end; i++) {
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
  }
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 24576) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 24576)));
  return btoa(chunks.join(''));
}

const out = document.querySelector('pre')!;
const wait = () => new Promise<void>((resolve) => {
  const check = () => (out.textContent ? setTimeout(check, 30) : resolve());
  check();
});
(async () => {
  for (const [name, play] of effects) {
    offline = new OfflineAudioContext(1, Math.round(3.4 * sampleRate), sampleRate);
    const audio = new AudioManager();
    audio.unlock();
    play(audio);
    const rendered = await offline.startRendering();
    await wait();
    out.textContent = JSON.stringify({ name, wav: encode(rendered.getChannelData(0)) });
  }
  await wait();
  out.textContent = 'DONE';
})();
`);
  const bundle = await rolldown({ input });
  const { output: [{ code }] } = await bundle.generate({ format: 'iife' });
  await bundle.close();
  const html = join(temp, 'bake.html');
  await writeFile(html, '<!doctype html><pre></pre><script>' + code + '</script>');
  await mkdir(destination, { recursive: true });
  let count = 0;
  await readExport(chrome, temp, html, ['--autoplay-policy=no-user-gesture-required'], async (chunk) => {
    const { name, wav } = JSON.parse(chunk);
    await writeFile(join(destination, name + '.wav'), Buffer.from(wav, 'base64'));
    count++;
  });
  console.log('Baked ' + count + ' sound effects');
} finally {
  await rm(temp, { recursive: true, force: true });
}
