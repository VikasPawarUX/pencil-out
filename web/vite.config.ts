import { readFileSync, writeFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/**
 * Game version, shown at the bottom of Settings. version.json holds the version
 * the NEXT production build will carry: every `npm run build` stamps it into
 * the game, then (once the build succeeds) bumps it by 0.01 for the build after.
 */
const VERSION_FILE = new URL('./version.json', import.meta.url);
const version: string = JSON.parse(readFileSync(VERSION_FILE, 'utf8')).version;

function bumpVersionAfterBuild(): Plugin {
  return {
    name: 'bump-version-after-build',
    apply: 'build',
    closeBundle(error?: Error) {
      if (error) return;
      const [major, minor] = version.split('.').map(Number);
      const next = minor >= 99 ? `${major + 1}.00` : `${major}.${String(minor + 1).padStart(2, '0')}`;
      writeFileSync(VERSION_FILE, `${JSON.stringify({ version: next }, null, 2)}\n`);
      console.log(`\nBuilt v${version}. The next build will be v${next}.`);
    },
  };
}

/**
 * The debug panel (src/debug) is development-only: main.ts loads it behind
 * import.meta.env.DEV, which production builds compile to `false`. This guard
 * fails any production build in which debug code still turns up, so it can
 * never ship by accident.
 */
function forbidDebugInBuild(): Plugin {
  const markers = ['dbg-info', 'installDebug', 'batchReport', 'visualTestLevel'];
  return {
    name: 'forbid-debug-in-build',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        const text = file.type === 'chunk' ? file.code : typeof file.source === 'string' ? file.source : '';
        const hit = markers.find((m) => text.includes(m));
        if (/debug|visualtest|batchvalidate/i.test(file.fileName) || hit) {
          this.error(`Debug code found in the production build (${file.fileName}${hit ? `: "${hit}"` : ''}).`);
        }
      }
    },
  };
}

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  plugins: [forbidDebugInBuild(), bumpVersionAfterBuild()],
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 800,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 120000,
  },
} as any);
