import { execFileSync } from 'node:child_process';

const options = process.argv.slice(2);
if (options.some((arg) => !/^--levels=\d+(,\d+)*$/.test(arg))) {
  throw Error('Usage: node tool/refresh_levels.mjs [--levels=3,4]');
}
for (const args of [
  ['tool/bake_campaign.mjs', ...options],
  ['tool/bake_campaign.mjs', '--pencils-only', ...options],
  ['tool/studio/build.mjs'],
]) {
  execFileSync(process.execPath, args, { cwd: new URL('../', import.meta.url), stdio: 'inherit' });
}
