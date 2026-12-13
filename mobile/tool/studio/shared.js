const xy = (c) => c.x + ',' + c.y;
const vectors = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
// Any bend already requires three cells, including both endpoints.
function shortDouble(a) {
  return a.double === true && a.cells.length < 3;
}
function checkDoubleSpacing(arrows) {
  const a = arrows.find(shortDouble);
  if (a) throw Error('Straight double-headed pencil ' + a.id + ' needs at least 3 cells');
}
function counts(b) {
  const a = b.arrows;
  return [
    a.filter((p) => !p.double && p.tape == null && p.ghostMark == null).length,
    a.filter((p) => p.double).length,
    b.woodBlocks.length,
    b.holes.length,
    a.filter((p) => p.tape != null).length / 2,
    a.filter((p) => p.ghostFrom != null).length,
    b.bounces.length,
  ];
}
function shapeMask(w, h, type) {
  return Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => {
      const i = (x + 0.5) / w,
        j = (y + 0.5) / h,
        mid = Math.abs(i - 0.5) < 0.24;
      return {
        L: i < 0.46 || j > 0.55,
        U: i < 0.33 || i > 0.67 || j > 0.6,
        T: mid || j < 0.45,
        Cross: mid || Math.abs(j - 0.5) < 0.23,
        Stairs: i <= Math.ceil(j * 4) / 4,
      }[type] === false
        ? '.'
        : '#';
    }).join(''),
  );
}
