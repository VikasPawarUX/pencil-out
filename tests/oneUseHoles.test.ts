import { describe, expect, it } from 'vitest';
import { holePlaytestLevels } from '../src/debug/holePlaytest';
import { generateLevel } from '../src/core/generator';
import { PuzzleState } from '../src/game/puzzleState';

const levels = holePlaytestLevels();
describe('one-use holes (prototype rule)', () => {
  it('every playtest board can be finished', () => {
    for (const lv of levels) expect(new PuzzleState(lv).stuck).toBe(false);
  });

  it('V1: sending B through the hole first closes it and loses the board; undo reopens it', () => {
    const st = new PuzzleState(levels[1]); // V1: A=0, B=1, C=2, D=3
    const res = st.tap(1);
    expect(res.kind).toBe('escape');
    expect(res.kind === 'escape' && res.closedHoles.length).toBe(1);
    expect(st.openHoles).toHaveLength(0);
    expect(st.stuck).toBe(true);
    const back = st.undo();
    expect(back?.reopened).toHaveLength(1);
    expect(st.stuck).toBe(false);
    expect(st.safeMoves().map((m) => m.id).sort()).toEqual([2, 3]);
  });

  it('V1: play can go on after the mistake, until a dead end (the player restarts)', () => {
    const st = new PuzzleState(levels[1]); // A=0, B=1, C=2, D=3
    st.tap(1); // the mistake: B spends the hole A needs
    expect(st.stuck).toBe(true);
    expect(st.freeMoves().length).toBeGreaterThan(0); // not a dead end yet: C and D can still go
    st.tap(2);
    st.tap(3);
    expect(st.freeMoves()).toHaveLength(0); // now A is the only pencil left, and it can't move
  });

  it('two-way holes: a pencil reaching either hole of a pair drops in (V2: E is captured at the far hole)', () => {
    const v2 = levels[2]; // D=0, E=1, F=2, G=3; E points up at hole 1's second hole
    expect(new PuzzleState({ ...v2, twoWayHoles: false }).freeMoves().map((m) => m.id)).toContain(1);
    const st = new PuzzleState(v2);
    const mc = st.checkMove(1)!;
    expect(mc.members[0].transit).toBeDefined(); // goes in at (5,0), comes out at (0,3) heading up
    expect(mc.free).toBe(false); // ... into the rubber
    // Using either hole closes the whole pair.
    const res = st.tap(2); // F
    expect(res.kind === 'escape' && res.closedHoles.length).toBe(1);
  });

  it('V1 solves in the verified order: C, D, A, B', () => {
    const st = new PuzzleState(levels[1]);
    for (const id of [2, 3, 0, 1]) expect(st.tap(id).kind).toBe('escape');
    expect(st.won).toBe(true);
  });

  it('safe moves never lead to a stuck board (random play on every playtest level)', () => {
    for (const lv of levels) {
      for (let trial = 0; trial < 20; trial++) {
        const st = new PuzzleState(lv);
        let seed = trial + 1;
        while (!st.won) {
          const safe = st.safeMoves();
          expect(safe.length).toBeGreaterThan(0);
          seed = (seed * 16807) % 2147483647;
          const m = safe[seed % safe.length];
          st.tap(m.id, m.end);
          expect(st.stuck).toBe(false);
        }
      }
    }
  });

  it('normal levels keep their holes open and are never stuck', () => {
    for (let l = 1; l <= 30; l++) {
      const st = new PuzzleState(generateLevel(l, 6));
      while (!st.won) {
        const m = st.freeMoves()[0];
        st.tap(m.id, m.end);
        expect(st.stuck).toBe(false);
        expect(st.openHoles.length).toBe(st.level.holes?.length ?? 0);
      }
    }
  });
});
