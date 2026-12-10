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
const game = new GameManager(canvas);
void game.start();

// Debug tools exist only in development builds (dead-code eliminated in production).
if (import.meta.env.DEV) {
  const params = new URLSearchParams(location.search);
  if (!params.has('nodebug')) {
    void import('./debug/debug').then((m) => {
      m.installDebug(game);
      const lvl = Number(params.get('level'));
      if (params.has('visualtest')) void import('./debug/visualTest').then((v) => game.loadCustom(v.visualTestLevel()));
      else if (lvl > 0) game.jumpTo(lvl);
    });
  }
}
