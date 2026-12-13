// The campaign plan: which mechanics, size and difficulty each of the 100
// slots gets, and the logical plan for a candidate board in a slot.
import 'dart:math';

import 'build.dart';
import 'geometry.dart';

class SlotSpec {
  SlotSpec(this.slot);
  final int slot;
  bool dbl = false, wood = false, hole = false, tape = false;
  bool ghost = false, bounce = false, multiBounce = false, allSix = false;
  int holes = 1;
  int pencils = 4;
  int width = 4, height = 4;
  Shape shape = Shape.rect;
  double target = 0; // difficulty percentile 0..1
  bool breather = false, showcase = false;
  String? intro;

  Set<String> get mechanics => {
    if (dbl) 'double',
    if (wood) 'wood',
    if (hole) 'hole',
    if (tape) 'tape',
    if (ghost) 'ghost',
    if (bounce) 'bounce',
  };
  int get signature => [hole, ghost, bounce].where((b) => b).length;
}

const intros = {
  'double': 3,
  'wood': 6,
  'hole': 9,
  'tape': 12,
  'ghost': 15,
  'bounce': 20,
};

/// Mechanic coverage for the whole campaign, worked out in advance so the
/// targets and the mandatory rules hold by construction (checked again on
/// the final campaign).
List<SlotSpec> campaignPlan(int seed) {
  final random = Random(seed);
  final slots = [for (var s = 1; s <= 100; s++) SlotSpec(s)];
  SlotSpec at(int s) => slots[s - 1];

  // Signature mechanics (portal P, ghost G, bounce B).
  for (final s in [9, 10, 11, 13, 14, 17, 19]) {
    at(s).hole = true;
  }
  for (final s in [15, 16, 18]) {
    at(s).ghost = true;
  }
  at(20).bounce = true;
  // 21-34: six portal-only, two ghost-only, four bounce-only, two P+G.
  final early = [
    'P',
    'B',
    'P',
    'G',
    'PG',
    'P',
    'B',
    'P',
    'B',
    'G',
    'P',
    'PG',
    'B',
    'P',
  ];
  for (final (i, code) in early.indexed) {
    final s = at(21 + i);
    s.hole = code.contains('P');
    s.ghost = code.contains('G');
    s.bounce = code.contains('B');
  }
  // 35-100: every slot has at least two: 22 with all three, 16 P+G, 14 P+B,
  // 14 G+B, spread so no two neighbours share the same pair.
  final late = [
    ...List.filled(22, 'PGB'),
    ...List.filled(16, 'PG'),
    ...List.filled(14, 'PB'),
    ...List.filled(14, 'GB'),
  ];
  List<String> arrangement = [];
  for (var attempt = 0; attempt < 500; attempt++) {
    final pool = [...late]..shuffle(random);
    final out = <String>[];
    var ok = true;
    while (pool.isNotEmpty) {
      final options = pool.where((c) => out.isEmpty || c != out.last).toList();
      if (options.isEmpty) {
        ok = false;
        break;
      }
      final pick = options[random.nextInt(options.length)];
      pool.remove(pick);
      out.add(pick);
    }
    // The finale gets all three.
    if (ok && out.last == 'PGB') {
      arrangement = out;
      break;
    }
  }
  for (final (i, code) in arrangement.indexed) {
    final s = at(35 + i);
    s.hole = code.contains('P');
    s.ghost = code.contains('G');
    s.bounce = code.contains('B');
  }

  // Double-headed pencils: about 70 boards from level 3; wooden blocks:
  // about 50 from level 6, each one walling off one end of a double (that
  // is where a fixed block changes a decision); taped pairs: about 45 from
  // 12. Introduction levels show only their own new mechanic.
  bool isIntro(int s) => intros.values.contains(s) && s >= 9;
  for (final s in slots) {
    if (s.slot >= 3 && !isIntro(s.slot)) s.dbl = random.nextDouble() < .76;
    if (s.slot == 3 || s.slot == 6) s.dbl = true;
  }
  for (final s in slots.where(
    (s) => s.slot >= 6 && s.dbl && !isIntro(s.slot),
  )) {
    s.wood = random.nextDouble() < .70;
  }
  at(6).wood = true;
  for (final s in slots.where((s) => s.slot >= 12 && !isIntro(s.slot))) {
    s.tape = random.nextDouble() < .50;
  }
  at(12).tape = true;
  // Six boards with every special mechanic, late in the campaign.
  final allSix = [58, 68, 79, 88, 95, 100];
  for (final n in allSix) {
    final s = at(n);
    if (!(s.hole && s.ghost && s.bounce)) {
      // Swap with the nearest later or earlier PGB slot.
      final swap = slots
          .where(
            (o) =>
                o.slot >= 35 &&
                o.hole &&
                o.ghost &&
                o.bounce &&
                !allSix.contains(o.slot),
          )
          .reduce((a, b) => (a.slot - n).abs() < (b.slot - n).abs() ? a : b);
      final (h, g, b) = (s.hole, s.ghost, s.bounce);
      s
        ..hole = true
        ..ghost = true
        ..bounce = true;
      swap
        ..hole = h
        ..ghost = g
        ..bounce = b;
    }
    s
      ..dbl = true
      ..wood = true
      ..tape = true
      ..allSix = true;
  }
  // Only the six chosen boards carry all six mechanics.
  for (final s in slots.where(
    (s) => !s.allSix && s.hole && s.ghost && s.bounce,
  )) {
    if (s.dbl && s.wood && s.tape) s.tape = false;
  }
  // Taped pairs on at most 46 boards.
  final taped =
      slots.where((s) => s.tape && !s.allSix && !isIntro(s.slot)).toList()
        ..shuffle(Random(seed + 99));
  for (final s in taped.take(max(0, slots.where((s) => s.tape).length - 46))) {
    s.tape = false;
  }
  // No two consecutive boards with the same combination (from level 3, where
  // a second mechanic first exists): change the later board's extras.
  String combo(SlotSpec s) => s.mechanics.toList().join();
  for (var i = 3; i < slots.length; i++) {
    final s = slots[i], before = slots[i - 1];
    if (combo(s) != combo(before) ||
        isIntro(s.slot) ||
        s.slot == 6 ||
        s.allSix) {
      continue;
    }
    if (s.slot >= 12 && !(s.hole && s.ghost && s.bounce && s.dbl && s.wood)) {
      s.tape = !s.tape;
    } else if (s.slot >= 6 && s.dbl) {
      s.wood = !s.wood;
    } else {
      s.dbl = !s.dbl;
      if (!s.dbl) s.wood = false;
    }
  }
  // Two or more turns on one route: twelve boards with a rubber, from 28.
  final bouncers = slots.where((s) => s.bounce && s.slot >= 28).toList();
  final step = bouncers.length / 12;
  for (var i = 0; i < 12; i++) {
    bouncers[(i * step + step / 2).floor()].multiBounce = true;
  }
  // Two portal pairs on some later boards.
  for (final s in slots.where((s) => s.hole && s.slot >= 45)) {
    if (random.nextDouble() < (s.slot >= 80 ? .55 : .3)) s.holes = 2;
  }

  // Sizes, pencil counts, shapes and difficulty targets.
  const shapes = Shape.values;
  for (final s in slots) {
    final n = s.slot;
    s.breather = n >= 25 && n % 10 == 5;
    s.showcase = const [30, 50, 75, 100].contains(n);
    final (w, h, pencils, target) = switch (n) {
      <= 2 => (4, 4, 3, .02 + n * .02),
      <= 5 => (4, 5, 4, .05 + (n - 3) * .02),
      <= 8 => (5, 5, 5, .08 + (n - 6) * .02),
      <= 11 => (5, 5, 5, .13 + (n - 9) * .02),
      <= 14 => (5, 6, 6, .18 + (n - 12) * .02),
      <= 19 => (5, 6, 6, .22 + (n - 15) * .02),
      <= 25 => (6, 6, 7, .30 + (n - 20) * .015),
      <= 35 => (6, 6, 8, .38 + (n - 26) * .012),
      <= 50 => (6, 7, 9, .48 + (n - 36) * .009),
      <= 65 => (7, 7, 10, .60 + (n - 51) * .007),
      <= 80 => (7, 7, 11, .70 + (n - 66) * .006),
      <= 90 => (7, 8, 12, .79 + (n - 81) * .006),
      <= 99 => (7, 8, 12, .86 + (n - 91) * .007),
      _ => (8, 8, 13, .97),
    };
    final flip = random.nextBool();
    s.width = flip ? w : h;
    s.height = flip ? h : w;
    if (n == 100) {
      s
        ..width = 8
        ..height = 8;
    }
    s.pencils = pencils;
    s.target = target;
    if (s.breather) {
      s.pencils -= 2;
      s.target = max(.05, s.target - .15);
    }
    if (s.showcase) s.target = min(1, s.target + .04);
    s.shape = n <= 2 ? Shape.rect : shapes[(n * 5 + 3) % shapes.length];
  }
  for (final e in intros.entries) {
    at(e.value).intro = e.key;
  }
  return slots;
}

/// The logical plan of one candidate for [spec]: logic first, geometry later.
Plan makePlan(SlotSpec spec, Random random) {
  final steps = <Step>[];
  final archetypes = <String>{};
  // Blocks still owed: a later step must cover each one.
  final owed = <(int, Seg, String)>[];
  int add(Step s) {
    steps.add(s);
    return steps.length - 1;
  }

  // A later step takes owed blocks, nearest first.
  void settle(Step s, {int take = 1}) {
    for (var k = 0; k < take && owed.isNotEmpty; k++) {
      // Two lanes of one pair need two different pencils.
      final i = owed.indexWhere((o) => !s.blocks.any((b) => b.$1 == o.$1));
      if (i < 0) break;
      final (target, seg, role) = owed.removeAt(i);
      s.blocks.add((target, seg));
      archetypes.add(role);
    }
  }

  // On an introduction the new mechanic's own move is playable first: its
  // step owes no blocker (it still holds others up).
  var introFree = spec.intro != null;
  final base = add(Step(Kind.plain, role: 'opening'));
  var count = 1;
  if (spec.pencils >= 7 && random.nextDouble() < .5) {
    add(Step(Kind.plain, role: 'second branch'));
    count++;
  }

  // Mechanic cores, in a random order so they also block one another.
  final cores = <void Function()>[];
  final comboPB = spec.hole && spec.bounce && random.nextDouble() < .6;
  var holesLeft = spec.hole ? spec.holes : 0;
  var bounceLeft = spec.bounce ? 1 : 0;
  if (spec.hole) {
    for (var k = 0; k < spec.holes; k++) {
      cores.add(() {
        if (holesLeft <= 0) return;
        final traversals = holesLeft > 1 && random.nextBool() ? holesLeft : 1;
        holesLeft -= traversals;
        final combo = comboPB && bounceLeft > 0;
        if (combo) bounceLeft--;
        final s = Step(
          Kind.plain,
          hole: true,
          traversals: traversals,
          bounces: combo ? (spec.multiBounce ? 2 : 1) : 0,
          bounceFirst: random.nextBool(),
          role: combo ? 'portal and bounce route' : 'portal route',
        );
        settle(s);
        final h = add(s);
        count++;
        if (spec.intro == 'hole' && introFree) {
          introFree = false;
          s.keepClear = true;
          // Its straight way out is blocked: the portal is the way out.
          owed.add((h, Seg.counterfactual, 'portal dependency'));
        } else {
          owed.add((h, Seg.exit, 'portal dependency'));
        }
        if (combo) archetypes.add('combined route');
      });
    }
  }
  if (spec.bounce) {
    cores.add(() {
      if (bounceLeft <= 0) return;
      bounceLeft--;
      final s = Step(
        Kind.plain,
        bounces: spec.multiBounce ? 2 : 1,
        role: 'bounce route',
      );
      settle(s);
      final b = add(s);
      count++;
      if (spec.intro == 'bounce' && introFree) {
        introFree = false;
        s.keepClear = true;
        // Its straight way out is blocked: the rubber is the way out.
        owed.add((b, Seg.counterfactual, 'bounce routing'));
      } else {
        owed.add((b, Seg.bounce, 'bounce routing'));
      }
    });
  }
  if (spec.tape) {
    cores.add(() {
      final s = Step(Kind.tape, role: 'taped pair');
      settle(s);
      final t = add(s);
      count += 2;
      owed
        ..add((t, Seg.laneA, 'parallel clearance'))
        ..add((t, Seg.laneB, 'parallel clearance'));
    });
  }
  if (spec.dbl) {
    cores.add(() {
      final s = Step(
        Kind.double,
        woodOtherEnd: spec.wood,
        role: 'double-headed',
      );
      settle(s);
      final d = add(s);
      count++;
      if ((spec.intro == 'double' || spec.intro == 'wood') && introFree) {
        // Introduction: one end is walled off (by the wooden block, or by a
        // pencil on the head's way out) and the other end is the way out.
        introFree = false;
        s.keepClear = true;
        archetypes.add('alternative direction');
        if (spec.intro == 'double') {
          owed.add((d, Seg.head, 'alternative direction'));
        }
      } else if (spec.wood) {
        archetypes.add('alternative direction');
        owed.add((d, Seg.any, 'sequential chain'));
      } else {
        owed
          ..add((d, Seg.head, 'alternative direction'))
          ..add((d, Seg.tail, 'alternative direction'));
      }
    });
  }
  if (spec.ghost) {
    cores.add(() {
      final ghostBounce =
          spec.bounce && bounceLeft > 0 && random.nextDouble() < .5;
      if (ghostBounce) bounceLeft--;
      final ghostHole = spec.hole && holesLeft > 0 && random.nextDouble() < .45;
      if (ghostHole) holesLeft--;
      final g = Step(
        Kind.ghost,
        bounces: ghostBounce ? (spec.multiBounce ? 2 : 1) : 0,
        hole: ghostHole,
        role: 'ghost',
      );
      // The ghost holds something up while it sleeps.
      g.blocks.add((steps.length - 1, Seg.any));
      final gi = add(g);
      count++;
      if (ghostHole) owed.add((gi, Seg.exit, 'portal dependency'));
      if (ghostBounce) owed.add((gi, Seg.bounce, 'bounce routing'));
      archetypes.add('ghost activation');
      final ownerHole = spec.hole && holesLeft > 0 && random.nextDouble() < .5;
      if (ownerHole) holesLeft--;
      final o = Step(Kind.owner, ghost: gi, hole: ownerHole, role: 'ghost key');
      settle(o);
      final oi = add(o);
      count++;
      if (spec.intro == 'ghost' && introFree) {
        introFree = false;
        o.keepClear = true;
      } else {
        owed.add((oi, Seg.any, 'ghost activation'));
      }
      if (ownerHole) {
        archetypes.add('interconnected regions');
        owed.add((oi, Seg.exit, 'portal dependency'));
      }
    });
  }
  cores.shuffle(random);
  for (final core in cores) {
    core();
  }
  // Mechanics a core skipped (all its portals or rubbers taken by others)
  // are fine: the slot only needs the mechanic once.
  while (holesLeft > 0) {
    holesLeft--;
    final s = Step(Kind.plain, hole: true, role: 'portal route');
    settle(s);
    final h = add(s);
    count++;
    owed.add((h, Seg.exit, 'portal dependency'));
  }
  while (bounceLeft > 0) {
    bounceLeft--;
    final s = Step(
      Kind.plain,
      bounces: spec.multiBounce ? 2 : 1,
      role: 'bounce route',
    );
    settle(s);
    final b = add(s);
    count++;
    owed.add((b, Seg.bounce, 'bounce routing'));
  }

  // Fillers: settle what is owed, then shape depth and branching.
  final style = ([
    'chain',
    'branching',
    'converging',
    'chain reaction',
    'regions',
  ]..shuffle(random)).first;
  while (owed.isNotEmpty || count < spec.pencils) {
    final s = Step(Kind.plain, role: style);
    if (owed.isNotEmpty) {
      settle(
        s,
        take: style == 'branching' || style == 'chain reaction' ? 2 : 1,
      );
    } else {
      final last = steps.length - 1;
      switch (style) {
        case 'chain':
          s.blocks.add((last, Seg.any));
          archetypes.add('sequential chain');
        case 'branching' || 'chain reaction':
          final a = random.nextInt(steps.length);
          final b = random.nextInt(steps.length);
          s.blocks.add((last, Seg.any));
          if (a != last) s.blocks.add((a, Seg.any));
          if (b != last && b != a && style == 'chain reaction') {
            s.blocks.add((b, Seg.any));
          }
          archetypes.add(style);
        case 'converging':
          final a = random.nextInt(steps.length);
          s.blocks.add((a, Seg.any));
          archetypes.add('converging');
        default:
          s.blocks.add((random.nextInt(steps.length), Seg.any));
          s.role = 'distant';
          archetypes.add('interconnected regions');
      }
    }
    // Some fillers are double-headed too, for OR choices.
    if (spec.dbl && random.nextDouble() < .2 && s.blocks.length == 1) {
      final d = Step(Kind.double, role: 'double-headed', blocks: s.blocks);
      final di = add(d);
      owed
        ..add((di, Seg.head, 'alternative direction'))
        ..add((di, Seg.tail, 'alternative direction'));
    } else {
      add(s);
    }
    count++;
    if (count > spec.pencils + 6) break;
  }
  // Nothing blocks an introduction's first move: blocks aimed at it go to
  // the opening pencil instead.
  for (final s in steps) {
    final kept = [
      for (final b in s.blocks)
        steps[b.$1].keepClear && b.$2 != Seg.counterfactual && b.$2 != Seg.head
            ? (base, Seg.any)
            : b,
    ];
    s.blocks
      ..clear()
      ..addAll({...kept});
  }
  if (base < 0) throw StateError('no base');
  return Plan(steps, archetypes.toList()..sort());
}
