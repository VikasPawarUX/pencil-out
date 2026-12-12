/**
 * The 100-level plan (generator v7). One row per level: what it is for, its
 * board, what goes on it, the interactions it must show, and how much
 * thinking it should take.
 *
 *  - Mechanics arrive on hand-made teaching levels, never earlier:
 *    double-headed pencils on 3, rubbers on 6, holes on 10, taped pencils on 15,
 *    ghost pencils on 20 (Level 20 is kept as authored: run the curator from 21).
 *  - Ghosts are never decoration: each must wait while its match is stuck (GD)
 *    or block another pencil while locked (GB), and on a board with other
 *    mechanics the ghost pair must work with one of them (DG, GT, GH, GX, GG).
 *    Levels 1-2 teach tapping and waiting. From 16 every mechanic is available.
 *  - Every other row is built by scripts/curate/curate.ts: candidate boards
 *    are grown to the recipe, checked exactly (core/levelCheck), and the one
 *    closest to `think` that passes every gate is kept. A board must show the
 *    row's `focus` interactions, and on boards with two or more mechanics each
 *    mechanic must change another one's escape (core/levelCheck Interaction).
 *  - Difficulty comes from interactions, not size: boards stay between 5x5
 *    and 8x7, pencils are at most 4 cells long, and counts grow slowly.
 *  - A rubber can only hold up one end of a double-headed pencil, or make a
 *    pencil need a hole, so levels without holes never have more rubbers than
 *    doubles.
 *  - Holes are always one-use and two-way. `traps`: positions where a clear
 *    move would lose the level.
 *  - Levels ending in 5 (from 25) are breathers; 30, 50, 75 and 100 are showcases.
 *
 * Row format: level | idea | board | pencils | max length | D R T H [G] | traps | think | focus
 *   board: WxH and a shape (rect, L, T, U, plus, stairs, notch, H, diamond).
 *   Cut-outs only ever touch the board's edge: never a gap inside the board,
 *   which pencils would slide across and players could mistake for a hole.
 *   D R T H G: double-headed pencils, rubbers, taped pairs, hole pairs, ghost pairs
 *   (a ghost pair is two pencils: the ghost and the pencil it waits for)
 *   focus: interactions the level is about (see Interaction in core/levelCheck)
 */
import type { Interaction } from '../../src/core/levelCheck';

export type Shape = 'rect' | 'L' | 'T' | 'U' | 'plus' | 'stairs' | 'notch' | 'H' | 'diamond';

export interface Slot {
  level: number;
  idea: string;
  hand?: 'tutorial1' | 'tutorial2' | 'double' | 'rubber' | 'tape' | 'hole';
  w: number;
  h: number;
  shape: Shape;
  pencils: [number, number];
  maxLen: number;
  doubles: number;
  rubbers: number;
  tapes: number;
  holes: number;
  /** Ghost pairs (a ghost and the pencil it waits for). */
  ghosts: number;
  traps: number;
  think: number;
  /** Interactions the level must show (core/levelCheck). */
  focus: Interaction[];
  breather: boolean;
  showcase: boolean;
}

const ROWS = `
1 | Tap a pencil and it slides out | hand:tutorial1
2 | Pencils slide the way they point | hand:tutorial2
3 | Double-headed pencils leave by either end | hand:double
4 | Choose the open end | 5x5 rect | 5-5 | 4 | 1 0 0 0 | 0 | 5.5 | -
5 | Two doubles, one waits for the other | 5x6 L | 6-6 | 4 | 2 0 0 0 | 0 | 7.3 | DD
6 | Rubbers block the way for good | hand:rubber
7 | A rubber shuts one end | 5x5 notch | 7-7 | 4 | 1 1 0 0 | 0 | 10.4 | DR
8 | Two rubbers, two doubles | 6x5 rect | 7-7 | 4 | 2 2 0 0 | 0 | 9.5 | DR,DD
9 | The far end | 5x6 stairs | 6-6 | 4 | 2 1 0 0 | 0 | 7.8 | DR,DD
10 | In one hole, out the other | hand:hole
11 | The far side is blocked | 5x5 rect | 5-5 | 4 | 0 0 0 1 | 0 | 5 | HE
12 | The rubber is no wall | 5x6 L | 5-6 | 4 | 0 1 0 1 | 0 | 6 | HR
13 | One hole, two pencils | 6x5 notch | 5-5 | 4 | 0 1 0 1 | 1 | 6.5 | HX
14 | A double at the hole | 6x6 rect | 6-6 | 4 | 1 0 0 1 | 1 | 7 | HD
15 | Taped pencils move together | hand:tape
16 | Half a pair is not enough | 5x5 rect | 5-5 | 4 | 0 0 1 0 | 0 | 5.5 | TP
17 | Two holes | 6x6 notch | 6-7 | 4 | 1 1 0 2 | 1 | 8 | HX,HR
18 | Every end counts | 6x6 plus | 8-8 | 4 | 2 1 1 1 | 0 | 12 | DD,TD,HE
19 | Rubber corridor | 6x6 U | 7-7 | 4 | 2 2 0 1 | 1 | 8 | DR,HD
20 | Open the Portal Lane | 6x5 L | 6-6 | 4 | 0 0 1 1 1 | 0 | 7 | HT,GB
21 | The ghost waits its turn | 6x6 H | 7-8 | 4 | 0 0 0 0 1 | 0 | 10 | GD,GB
22 | A double frees the ghost | 6x6 T | 7-7 | 4 | 1 1 0 0 1 | 0 | 8 | DG,DR
23 | The ghost takes the portal | 6x6 notch | 7-7 | 4 | 0 0 0 1 1 | 1 | 8 | GH
24 | A ghost and a pair | 6x6 diamond | 7-8 | 4 | 1 0 1 0 1 | 0 | 11.5 | GT,DG
25 | Breather: a hole and a pair | 5x5 plus | 6-6 | 4 | 0 0 1 1 0 | 0 | 6 | HT
26 | The tempting end | 6x6 L | 7-7 | 4 | 2 0 0 1 0 | 1 | 9 | HD,DX
27 | The ghost in the doorway | 6x6 U | 7-7 | 4 | 1 1 0 1 1 | 1 | 9 | GB,HR
28 | Pair past a jammed exit | 6x6 stairs | 7-7 | 4 | 0 0 1 2 0 | 1 | 9.5 | HE,HT
29 | Doubles hold the ghost | 7x6 T | 8-8 | 4 | 2 0 1 0 1 | 0 | 9.5 | DG,TD
30 | Showcase: all five, once each | 6x6 rect | 9-9 | 4 | 1 1 1 1 1 | 1 | 10.5 | DR,HT,GB
31 | Save the hole for the ghost | 6x6 stairs | 7-7 | 4 | 0 1 0 1 1 | 2 | 10 | GX,HR
32 | The pair clears the way | 6x7 L | 8-8 | 4 | 1 0 1 1 0 | 1 | 10.5 | HT,HD
33 | Rubbers pick the end | 6x6 plus | 8-8 | 4 | 2 2 0 0 1 | 0 | 10 | DR,DG
34 | Two holes, one double | 7x6 notch | 8-8 | 4 | 1 0 0 2 0 | 2 | 11 | HD,HX
35 | Breather: a held double | 6x5 rect | 6-6 | 4 | 1 1 0 0 1 | 0 | 7 | DR
36 | Ghost chain | 6x6 T | 8-8 | 4 | 0 0 1 0 2 | 0 | 11 | GG,GT
37 | Hidden ways out | 6x6 plus | 8-8 | 4 | 0 2 0 2 0 | 1 | 11.5 | HR,HE
38 | The double takes the hole | 6x6 rect | 8-8 | 4 | 2 1 0 1 0 | 1 | 11.5 | HD,DR
39 | The pair saves the hole | 7x6 U | 8-8 | 4 | 0 1 1 1 0 | 2 | 12 | HT,HX
40 | Look twice | 6x6 L | 9-9 | 4 | 1 0 1 1 1 | 1 | 12.5 | XL,GB
41 | The rubber gate | 6x6 stairs | 8-8 | 4 | 1 2 0 1 0 | 2 | 12.5 | HR,DR,HX
42 | Lanes | 7x6 rect | 9-9 | 4 | 1 0 2 0 1 | 0 | 12 | TT,GT
43 | Two doors, one key | 6x6 plus | 8-8 | 4 | 0 1 0 2 0 | 2 | 13 | HX,HR
44 | Ghost at the portal | 6x7 notch | 8-8 | 4 | 1 0 0 2 1 | 2 | 13 | GH,HD
45 | Breather: separate lanes | 6x6 rect | 7-7 | 4 | 0 0 1 1 0 | 0 | 8.5 | HT
46 | The pair waits at the exit | 6x6 T | 9-9 | 4 | 1 0 1 1 0 | 2 | 13.5 | HE,TD
47 | Rubbers on the diamond | 7x7 diamond | 9-9 | 4 | 1 2 0 2 0 | 2 | 14 | HR,DR
48 | Ghosts and pairs | 6x6 L | 9-9 | 4 | 1 0 1 1 1 | 1 | 14 | GT,HT
49 | The tempting crossing | 6x6 stairs | 9-9 | 4 | 2 1 0 1 0 | 2 | 14 | DX,HD
50 | Showcase: all five, all linked | 7x7 rect | 11-11 | 4 | 1 1 1 2 1 | 2 | 15.5 | DR,HT,GH,GB
51 | Exit jam | 6x6 notch | 8-8 | 4 | 0 0 0 2 0 | 2 | 14 | HE,HX
52 | Held doubles hold the ghosts | 6x7 U | 9-9 | 4 | 2 1 0 0 2 | 0 | 14 | DG,DR
53 | A hole behind a rubber | 6x6 plus | 9-9 | 4 | 1 2 0 1 0 | 2 | 14.5 | HR,HD
54 | Two pairs, one ghost | 7x6 T | 9-9 | 4 | 0 0 2 1 1 | 1 | 14.5 | GT,HT
55 | Breather: round the rubber | 6x5 rect | 7-7 | 4 | 1 1 0 1 0 | 1 | 8.5 | HR
56 | Mirror holes | 6x6 notch | 9-9 | 4 | 1 0 1 2 0 | 2 | 15 | HD,HT
57 | Rubber maze | 6x6 L | 9-9 | 4 | 2 2 0 1 1 | 2 | 15 | DR,HR,GB
58 | No holes this time | 7x6 stairs | 10-10 | 4 | 2 1 1 0 2 | 0 | 15 | DG,GT,DR
59 | Look again | 6x6 rect | 9-9 | 4 | 0 1 1 2 0 | 2 | 15.5 | XL,HR
60 | The wheel | 7x7 plus | 10-10 | 4 | 2 1 1 1 1 | 2 | 16 | DR,TD,GH
61 | Three holes | 7x7 H | 9-9 | 4 | 0 0 0 3 0 | 2 | 16 | HX,HE
62 | The ghost needs that hole | 6x6 notch | 9-9 | 4 | 1 1 0 1 1 | 2 | 16 | GX,DR
63 | Doubles everywhere | 6x7 T | 9-9 | 4 | 3 1 0 1 0 | 2 | 16 | DX,HD,DR
64 | Two halves | 7x7 H | 10-10 | 4 | 1 1 2 2 0 | 2 | 16.5 | HT,HR
65 | Breather: a pair and a ghost | 6x6 rect | 8-8 | 4 | 0 0 1 1 1 | 1 | 11 | HT,GB
66 | Who goes first? | 6x6 stairs | 9-9 | 4 | 1 2 0 2 0 | 3 | 17 | HX,HR
67 | Taped detour | 6x6 L | 10-10 | 4 | 1 0 2 1 0 | 2 | 17 | HT,TT,TD
68 | Ghost relay | 6x6 plus | 10-10 | 4 | 1 1 0 1 2 | 2 | 17 | GG,GH
69 | Two exits jammed | 7x6 U | 10-10 | 4 | 0 1 1 2 0 | 3 | 17.5 | HE,HT
70 | A long look | 7x7 rect | 10-10 | 4 | 1 1 1 2 1 | 2 | 18 | XL,DR,GB
71 | Holes and rubbers | 6x6 notch | 9-9 | 4 | 0 2 0 2 0 | 3 | 17.5 | HR,HX
72 | Pairs of pairs | 7x6 T | 10-10 | 4 | 1 0 2 1 0 | 2 | 18 | TT,HT
73 | Double trouble | 6x6 L | 9-9 | 4 | 2 1 0 2 0 | 3 | 18 | DX,HD
74 | Ghosts behind doubles | 7x7 stairs | 10-10 | 4 | 2 1 0 1 2 | 3 | 18.5 | DG,GG,HD
75 | Showcase: hole relay | 7x7 diamond | 10-10 | 4 | 1 1 0 3 1 | 3 | 15 | HE,HX,GH
76 | Pair behind a rubber wall | 6x7 L | 10-10 | 4 | 2 2 1 0 1 | 0 | 18 | DR,TD,DG
77 | Three holes, one pair | 7x7 H | 10-10 | 4 | 0 0 1 3 0 | 3 | 19 | HT,HX
78 | The tempting pair | 6x6 rect | 10-10 | 4 | 1 1 1 1 0 | 3 | 19 | HT,HX,DR
79 | Corners | 7x7 plus | 10-10 | 4 | 2 1 0 2 0 | 3 | 19.5 | HD,HR
80 | Locked lanes | 7x7 notch | 10-10 | 4 | 1 0 1 2 1 | 3 | 20 | TD,GT,HE
81 | Rubber logic | 6x6 stairs | 9-10 | 4 | 2 2 0 2 0 | 3 | 20 | DR,HR,HD
82 | Exits everywhere | 7x7 diamond | 10-10 | 4 | 0 1 1 3 0 | 3 | 20 | HE,HR,HT
83 | Doubles at the doors | 6x7 U | 10-10 | 4 | 3 1 0 2 0 | 3 | 20.5 | HD,DX,DR
84 | Ghost in the crossing | 7x7 T | 10-10 | 4 | 1 1 1 2 1 | 3 | 20.5 | GX,HT,DR
85 | Breather: one of each | 6x6 plus | 9-9 | 4 | 1 1 1 1 1 | 1 | 13 | DR,GB
86 | Deep holes | 7x7 rect | 10-10 | 4 | 1 2 0 3 0 | 3 | 21 | HR,HX,HD
87 | Pair relay | 7x7 L | 10-10 | 4 | 1 0 2 2 0 | 3 | 21 | HT,TD,HE
88 | The narrow diamond | 7x7 diamond | 10-10 | 4 | 2 1 1 2 0 | 3 | 21.5 | DR,HD,HT
89 | Look three times | 6x6 notch | 10-10 | 4 | 1 1 1 2 0 | 2 | 21.5 | XL,HX
90 | Showcase: the ghost line | 7x7 stairs | 11-11 | 4 | 1 1 1 1 2 | 3 | 22 | GG,GT,DR,GH
91 | Rubber doors | 7x7 T | 10-10 | 4 | 1 2 0 3 0 | 3 | 22 | HR,HX,DR
92 | Taped crossing | 7x7 H | 11-11 | 4 | 1 0 2 2 0 | 3 | 22 | HT,TT
93 | Double exit | 7x6 U | 10-10 | 4 | 2 1 0 2 0 | 3 | 22 | HD,HE,DX
94 | The H | 8x7 H | 11-11 | 4 | 1 1 1 2 1 | 3 | 22.5 | HT,HR,GB
95 | Breather: crossing doubles | 6x6 rect | 9-9 | 4 | 1 0 1 2 0 | 2 | 15 | HT,HD
96 | Grand cross | 8x8 plus | 11-11 | 4 | 2 2 1 2 1 | 3 | 23 | DR,HR,HT,GB
97 | Grand stairs | 7x7 stairs | 11-11 | 4 | 1 1 1 2 2 | 3 | 23 | GG,HD,HX
98 | Grand H | 7x7 H | 11-11 | 4 | 2 1 1 3 0 | 3 | 23.5 | HD,HR,HT
99 | Grand T | 7x7 T | 10-11 | 4 | 2 1 1 2 1 | 3 | 24 | TD,DR,GX,HT
100 | Finale: everything, all linked | 8x8 diamond | 12-12 | 4 | 2 2 1 2 2 | 3 | 25 | DR,HR,HT,GG,GB
`;

/**
 * Levels without holes, where no clear move can lose, so the order is where
 * the thinking is: each must be a real chain, not a pile of pencils that
 * leave in any order. At most this many winning move orders. Levels 4-9 come
 * before portals; 18 (hand-edited, with one portal) must stay a tight chain too. Level 21 uses the same gate to reinforce ghosts.
 * Level 79 (audited Dec 2026) had over 3,000 winning orders: capped at 300.
 */
/**
 * Levels rebuilt after an audit found too many pencils pointing at open
 * space (Dec 2026). On these, no pencil may be loose (free from the start
 * and in nobody's way), and at most this share of pencils may have a clear
 * path at the start.
 */
export const TIGHT_LEVELS: Readonly<Record<number, number>> = {
  26: 0.4, 27: 0.4, 33: 0.4, 34: 0.4, 38: 0.4, 50: 0.4, 53: 0.4,
  56: 0.4, 61: 0.4, 75: 0.4, 79: 0.4, 83: 0.4, 99: 0.4,
};

export const EARLY_ORDER_CAP: Readonly<Record<number, number>> = { 4: 6, 5: 8, 7: 6, 8: 10, 9: 6, 18: 6, 21: 4, 79: 300 };

/**
 * Boards stay small, so thinking can't climb as fast late on: targets past 14
 * grow at a little over half the written rate (25 becomes about 20).
 */
const compact = (t: number) => (t <= 14 ? t : 14 + (t - 14) * 0.55);

export const PLAN: Slot[] = ROWS.trim().split('\n').map((line) => {
  const cols = line.split('|').map((s) => s.trim());
  const level = Number(cols[0]);
  const idea = cols[1];
  const base = { level, idea, breather: level >= 25 && level % 10 === 5, showcase: [30, 50, 75, 100].includes(level) };
  if (cols[2].startsWith('hand:')) {
    return { ...base, hand: cols[2].slice(5) as Slot['hand'], w: 0, h: 0, shape: 'rect', pencils: [0, 0], maxLen: 0, doubles: 0, rubbers: 0, tapes: 0, holes: 0, ghosts: 0, traps: 0, think: 0, focus: [], breather: false };
  }
  const [dims, shape] = cols[2].split(' ');
  const [w, h] = dims.split('x').map(Number);
  const [pMin, pMax] = cols[3].split('-').map(Number);
  const [doubles, rubbers, tapes, holes, ghosts = 0] = cols[5].split(' ').map(Number);
  return {
    ...base, w, h, shape: shape as Shape, pencils: [pMin, pMax] as [number, number], maxLen: Number(cols[4]),
    doubles, rubbers, tapes, holes, ghosts, traps: Number(cols[6]), think: compact(Number(cols[7])),
    focus: cols[8] === '-' ? [] : (cols[8].split(',') as Interaction[]),
  };
});
