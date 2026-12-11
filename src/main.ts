import './style.css';
// Pally Bold (Indian Type Foundry, via Fontshare), bundled with the game so
// there are no font requests at run time. The one weight is registered for
// the whole weight range, so all text uses the real Bold letters (no
// synthesised bold). Fredoka stays next in the font stack as the fallback.
import pallyUrl from './assets/fonts/Pally-Bold.otf?url';
import fredokaUrl from '@fontsource-variable/fredoka/files/fredoka-latin-wght-normal.woff2?url';
import { GameManager } from './game/gameManager';

const pally = new FontFace('Pally', `url(${pallyUrl}) format('opentype')`, { weight: '100 900', display: 'swap' });
document.fonts.add(pally);
void pally.load().catch(() => {});
// Fallback for any character Pally lacks (loaded only if one appears).
document.fonts.add(new FontFace('Fredoka', `url(${fredokaUrl}) format('woff2')`, { weight: '300 700', display: 'swap' }));

const canvas = document.getElementById('scene') as HTMLCanvasElement;
async function startGame(): Promise<void> {
  // Playtest routes and tools are removed from production builds.
  if (import.meta.env.DEV) {
    const params = new URLSearchParams(location.search);
    const interactions = params.has('interactions');
    const maze = !interactions && params.has('maze');
    // ?holes: the one-use holes prototype (docs/level-design-proposal.md), with its own save.
    const holes = !interactions && !maze && params.has('holes');
    const levels = interactions ? (await import('./debug/interactionPlaytest')).interactionPlaytestLevels()
      : maze ? (await import('./debug/mazePlaytest')).mazePlaytestLevels()
      : holes ? (await import('./debug/holePlaytest')).holePlaytestLevels() : undefined;
    // ?curated=N: the normal game (curated levels 1-100) on its own save, so testing never touches real progress.
    const curated = !levels && params.has('curated');
    const saveKey = holes ? 'pencilout.hole-playtest' : curated ? 'pencilout.curated-playtest' : undefined;
    const game = new GameManager(canvas, levels, interactions, saveKey);
    const requestedLevel = Number(params.get(interactions ? 'interactions' : maze ? 'maze' : holes ? 'holes' : curated ? 'curated' : 'level'));
    void game.start(levels && requestedLevel > 0 ? Math.floor(requestedLevel) : undefined);
    if (!params.has('nodebug')) {
      void import('./debug/debug').then((m) => {
        m.installDebug(game, maze, interactions);
        if (!levels && params.has('visualtest')) void import('./debug/visualTest').then((v) => game.loadCustom(v.visualTestLevel()));
        else if (!levels && requestedLevel > 0) game.jumpTo(requestedLevel);
      });
    }
    return;
  }
  await new GameManager(canvas).start();
}
void startGame();
