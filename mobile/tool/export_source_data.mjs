// Exports the source dictionaries and one original-engine playthrough per level.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const original = resolve(process.argv[2] ?? '../web');
const temp = await mkdtemp(join(tmpdir(), 'pencilout-rules-'));
try {
  const { rolldown } = await import(pathToFileURL(join(original, 'node_modules/rolldown/dist/index.mjs')));
  const input = join(temp, 'fixtures.ts');
  const source = await readFile(new URL('./rule_fixtures.ts', import.meta.url), 'utf8');
  await writeFile(input, source.replaceAll('@original/', original + '/src/'));
  const bundle = await rolldown({ input });
  const { output: [{ code }] } = await bundle.generate({ format: 'esm' });
  await bundle.close();
  const output = join(temp, 'fixtures.mjs');
  await writeFile(output, code);
  const { fixtures, strings, languages } = await import(pathToFileURL(output));
  await writeFile('test/source_rule_fixtures.json', JSON.stringify(fixtures) + '\n');
  await writeFile('assets/original/localization.json', JSON.stringify({ strings, languages }, null, 2) + '\n');
} finally {
  await rm(temp, { recursive: true, force: true });
}
