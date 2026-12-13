// Logical plans and reverse construction.
//
// A plan is written first: the steps of the intended solution in reverse
// (step 0 leaves last), what each step is (a plain pencil, a double-headed
// one, a taped pair, a ghost, a ghost's owner), the mechanic its own escape
// uses (a portal, one or more rubber turns) and which earlier steps it must
// block, and where (before or after a portal, after a turn, on one end of a
// double, on one lane of a taped pair). Geometry comes second: pieces are
// added to a solved, empty board one step at a time, each placed so its
// planned escape is clear on the board as it is so far and so it sits on the
// routes it is meant to block. Portals, rubbers and wooden blocks are placed
// together with the pencil that needs them, so every one has a purpose.
//
// Two rules keep every route the same in every reachable state:
// * a portal pair is crossed by one pencil only, and no other route touches
//   its mouths; closing it after use cannot change anyone else's route;
// * a portal, rubber or block is never placed on a route already traced.
// Pencils never change routes, only block them. So removals only ever clear
// paths, every legal move is safe, the greedy solver is complete, and the
// compatibility rules checked on these routes hold in every reachable state.
import 'dart:math';

import 'package:pencilout/src/level.dart';
import 'package:pencilout/src/puzzle.dart';

import 'geometry.dart';

/// `counterfactual`: the straight line the target's tip would take with no
/// portal or rubber, past where its real route turns away (so the prop is
/// what lets it out).
enum Seg {
  any,
  exit,
  bounce,
  head,
  tail,
  laneA,
  laneB,
  beforeTurn,
  counterfactual,
}

enum Kind { plain, double, tape, ghost, owner }

class Step {
  Step(
    this.kind, {
    this.hole = false,
    this.traversals = 1,
    this.bounces = 0,
    this.ghost,
    this.woodOtherEnd = false,
    List<(int, Seg)>? blocks,
    this.straight = false,
    this.role = 'free',
    this.bounceFirst = false,
  }) : blocks = blocks ?? [];

  final Kind kind;
  bool hole;
  final int traversals;
  int bounces;
  final int? ghost;
  bool woodOtherEnd;
  final List<(int, Seg)> blocks;
  bool straight;
  String role;
  bool bounceFirst;

  /// Nothing may ever block this step's route (an introduction's first move).
  bool keepClear = false;

  bool get needsStraight => straight || kind == Kind.tape;
}

class Pen {
  Pen(this.cells, this.step, {this.dbl = false});
  final List<Cell> cells;
  final int step;
  final bool dbl;
  int? partner;
  int? owner; // for a ghost: the index of the pencil that must leave first
  bool isOwner = false;
  Tip tip = Tip.head;
  final routes = <Tip, Route>{};

  Direction dirOf(Tip t) => t == Tip.head
      ? Direction.between(cells[cells.length - 2], cells.last)
      : Direction.between(cells[1], cells.first);
  List<Cell> oriented(Tip t) => t == Tip.head ? cells : cells.reversed.toList();
  Iterable<Tip> get tips => dbl ? Tip.values : const [Tip.head];
  bool get canBounce => partner == null;
  Route get planned => routes[tip]!;
}

class Plan {
  Plan(this.steps, this.archetypes);
  final List<Step> steps;
  final List<String> archetypes;
}

class Built {
  Built(this.board, this.props, this.pens, this.plan);
  final Board board;
  final Props props;
  final List<Pen> pens;
  final Plan plan;
  final portalUser = <int, int>{};
}

/// Reverse construction with backtracking. Returns null when the budget runs
/// out; [reject] counts why placements were turned down.
class Builder {
  Builder(this.board, this.plan, this.random, this.reject, {this.budget = 900});

  final Board board;
  final Plan plan;
  final Random random;
  final void Function(String) reject;
  int budget;

  Built? run() {
    final props = Props();
    final pens = <Pen>[];
    final stepPens = <int, List<int>>{};
    final users = <int, int>{};
    return _place(0, props, pens, stepPens, users);
  }

  Map<Cell, int> _occupancy(List<Pen> pens, Props props) => {
    for (final w in props.woods) w: -2,
    for (final (i, p) in pens.indexed)
      for (final c in p.cells) c: i,
  };

  Set<Cell> _protected(List<Pen> pens) => {
    for (final p in pens)
      for (final r in p.routes.values) ...r.cells,
  };

  Built? _place(
    int index,
    Props props,
    List<Pen> pens,
    Map<int, List<int>> stepPens,
    Map<int, int> users,
  ) {
    if (index == plan.steps.length) {
      return Built(board, props, pens, plan)..portalUser.addAll(users);
    }
    if (budget-- <= 0) return null;
    final step = plan.steps[index];
    final options = _options(index, step, props, pens, stepPens);
    if (options.isEmpty) {
      reject('no placement for ${step.role}');
      return null;
    }
    for (final option in options.take(4)) {
      if (budget <= 0) return null;
      final nextProps = option.props;
      final nextPens = [...pens, ...option.pens];
      final nextSteps = {
        ...stepPens,
        index: [for (var i = 0; i < option.pens.length; i++) pens.length + i],
      };
      final nextUsers = {...users};
      for (final (i, pen) in option.pens.indexed) {
        for (final portal in pen.planned.portals) {
          nextUsers[portal] = pens.length + i;
        }
      }
      final done = _place(index + 1, nextProps, nextPens, nextSteps, nextUsers);
      if (done != null) return done;
    }
    return null;
  }

  /// Candidate placements for [step], best first.
  List<({List<Pen> pens, Props props, double score})> _options(
    int index,
    Step step,
    Props props,
    List<Pen> pens,
    Map<int, List<int>> stepPens,
  ) {
    final occ = _occupancy(pens, props);
    final protectedCells = _protected(pens);
    final propCells = props.cells;
    // The cells this step has to cover, one set per target.
    final targets = <Set<Cell>>[];
    for (final (target, seg) in step.blocks) {
      final ids = stepPens[target]!;
      Route routeFor(Pen p, Tip t) => p.routes[t]!;
      final first = pens[ids.first];
      final Iterable<Cell> cells = switch (seg) {
        Seg.any => [
          for (final id in ids) ...routeFor(pens[id], pens[id].tip).cells,
        ],
        Seg.exit => first.planned.afterExit,
        Seg.bounce => first.planned.afterBounce,
        Seg.beforeTurn =>
          first.planned.bounceAt.isEmpty
              ? first.planned.cells
              : first.planned.cells.take(first.planned.bounceAt.first),
        Seg.head => routeFor(first, Tip.head).cells,
        Seg.tail => routeFor(first, Tip.tail).cells,
        Seg.laneA => routeFor(pens[ids.first], Tip.head).cells,
        Seg.laneB => routeFor(pens[ids.last], Tip.head).cells,
        Seg.counterfactual => trace(
          board,
          Props(),
          first.oriented(first.tip),
          first.dirOf(first.tip),
          canBounce: false,
          taped: false,
        ).cells.where((c) => !first.planned.cells.contains(c)),
      };
      final open = cells
          .where(
            (c) =>
                board.paper(c) && !occ.containsKey(c) && !propCells.contains(c),
          )
          .toSet();
      if (open.isEmpty) return const [];
      targets.add(open);
    }
    // Other lanes of a taped pair must not be blocked by the same pencil.
    final avoid = <Set<Cell>>[];
    for (final (target, seg) in step.blocks) {
      final ids = stepPens[target]!;
      if (seg == Seg.laneA) {
        avoid.add(pens[ids.last].routes[Tip.head]!.cells.toSet());
      }
      if (seg == Seg.laneB) {
        avoid.add(pens[ids.first].routes[Tip.head]!.cells.toSet());
      }
    }

    final lengths = step.kind == Kind.tape
        ? [3, 2, 4]
        : step.needsStraight
        ? [3, 2, 4]
        : [3, 2, 4, 3];
    final bodies = <List<Cell>>[];
    for (final length in lengths.toSet()) {
      if (step.kind == Kind.double && length < 3) continue;
      if (targets.isNotEmpty) {
        final anchor = targets.first.toList()..shuffle(random);
        for (final cell in anchor.take(5)) {
          bodies.addAll(pathsThrough(board, cell, length));
        }
      } else {
        bodies.addAll(pathsAnywhere(board, length, random, 70));
      }
    }
    bodies.shuffle(random);

    final out = <({List<Pen> pens, Props props, double score})>[];
    for (final body in bodies.take(900)) {
      if (out.length >= 24) break;
      if (body.any((c) => occ.containsKey(c) || propCells.contains(c))) {
        continue;
      }
      if (step.needsStraight && !isStraight(body)) continue;
      if (!targets.every((t) => body.any(t.contains))) continue;
      if (avoid.any((a) => body.any(a.contains))) continue;
      for (final candidate in _shapes(step, body, occ, propCells)) {
        final placed = _fit(
          step,
          candidate,
          props,
          pens,
          occ,
          protectedCells,
          stepPens,
        );
        if (placed == null) continue;
        out.add(placed);
      }
    }
    out.sort((a, b) => b.score.compareTo(a.score));
    // Keep some variety among the best.
    final best = out.take(10).toList()..shuffle(random);
    return best;
  }

  /// The pencils a step adds for one body: the body in either direction, and
  /// for a taped pair a parallel partner beside it.
  Iterable<List<Pen>> _shapes(
    Step step,
    List<Cell> body,
    Map<Cell, int> occ,
    Set<Cell> propCells,
  ) sync* {
    final orders = [body, body.reversed.toList()]..shuffle(random);
    for (final cells in orders) {
      switch (step.kind) {
        case Kind.tape:
          final dir = Direction.between(cells[0], cells[1]);
          for (final side in Direction.values) {
            if (side == dir || side.index == (dir.index + 2) % 4) continue;
            final other = [for (final c in cells) side.step(c)];
            if (other.any(
              (c) =>
                  !board.paper(c) ||
                  occ.containsKey(c) ||
                  propCells.contains(c),
            )) {
              continue;
            }
            yield [Pen(cells, -1), Pen(other, -1)];
          }
        case Kind.double:
          for (final tip in Tip.values) {
            yield [Pen(cells, -1, dbl: true)..tip = tip];
          }
        default:
          yield [Pen(cells, -1)];
      }
    }
  }

  ({List<Pen> pens, Props props, double score})? _fit(
    Step step,
    List<Pen> fresh,
    Props props,
    List<Pen> pens,
    Map<Cell, int> occ,
    Set<Cell> protectedCells,
    Map<int, List<int>> stepPens,
  ) {
    final index = pens.length;
    final made = [
      for (final p in fresh)
        Pen(p.cells, plan.steps.indexOf(step), dbl: p.dbl)..tip = p.tip,
    ];
    if (step.kind == Kind.tape) {
      made[0].partner = index + 1;
      made[1].partner = index;
    }
    if (step.kind == Kind.owner) {
      made[0].isOwner = true;
    }
    if (step.kind == Kind.ghost) {
      made[0].owner = -1; // linked when the owner arrives
    }
    final occupied = {
      ...occ,
      for (final (i, p) in made.indexed)
        for (final c in p.cells) c: index + i,
    };
    var nextProps = props;
    final lead = made.first;
    final leadBody = lead.oriented(lead.tip);
    final leadDir = lead.dirOf(lead.tip);
    Route traceLead(Props using) => trace(
      board,
      using,
      leadBody,
      leadDir,
      canBounce: lead.canBounce,
      taped: lead.partner != null,
    );

    bool clear(Iterable<Cell> cells, Set<int> own) => cells.every((c) {
      final who = occupied[c];
      return who == null || own.contains(who);
    });
    final own = {for (var i = 0; i < made.length; i++) index + i};
    bool placeable(Cell c, Props using) =>
        board.paper(c) &&
        !occupied.containsKey(c) &&
        !using.cells.contains(c) &&
        !protectedCells.contains(c) &&
        !made.any((p) => p.cells.contains(c));

    // Props for this pencil's own escape: rubber turns and a portal.
    final order = <String>[
      ...List.filled(step.bounces, 'bounce'),
      if (step.hole) ...List.filled(step.traversals, 'hole'),
    ];
    if (step.hole && step.bounces > 0 && !step.bounceFirst) {
      order
        ..remove('hole')
        ..insert(0, 'hole');
    }
    for (final prop in order) {
      final route = traceLead(nextProps);
      final from = switch (prop) {
        'bounce' => route.bounceAt.isEmpty ? 0 : route.bounceAt.last + 1,
        _ => route.bounceAt.isEmpty ? 0 : route.bounceAt.last + 1,
      };
      final start = max(
        from,
        route.portal == null ? 0 : route.entranceSteps + 1,
      );
      final choices = <int>[
        for (var k = start; k < route.cells.length; k++)
          if (placeable(route.cells[k], nextProps)) k,
      ];
      // Only spots the tip can reach: the route before them must be clear.
      choices.removeWhere((k) => !clear(route.cells.take(k), own));
      if (choices.isEmpty) return null;
      choices.shuffle(random);
      Props? found;
      for (final k in choices.take(4)) {
        final cell = route.cells[k];
        if (prop == 'bounce') {
          for (final slash in [true, false]..shuffle(random)) {
            final trial = nextProps.copy()
              ..rubbers.add((cell: cell, slash: slash));
            final r = traceLead(trial);
            if (r.valid && r.cells.length > k + 1) {
              found = trial;
              break;
            }
          }
        } else {
          final exits =
              board.cells
                  .where(
                    (e) =>
                        placeable(e, nextProps) &&
                        e != cell &&
                        (e.x - cell.x).abs() + (e.y - cell.y).abs() >= 3,
                  )
                  .toList()
                ..shuffle(random);
          for (final e in exits.take(12)) {
            final trial = nextProps.copy()..portals.add((a: cell, b: e));
            final r = traceLead(trial);
            if (r.valid &&
                r.portals.contains(trial.portals.length - 1) &&
                r.afterExit.length >= 2) {
              found = trial;
              break;
            }
          }
        }
        if (found != null) break;
      }
      if (found == null) return null;
      nextProps = found;
    }
    if (step.woodOtherEnd) {
      final other = lead.tip == Tip.head ? Tip.tail : Tip.head;
      final route = trace(
        board,
        nextProps,
        lead.oriented(other),
        lead.dirOf(other),
        canBounce: lead.canBounce,
        taped: false,
      );
      final spots = [
        for (final c in route.cells.take(3))
          if (placeable(c, nextProps)) c,
      ];
      if (spots.isEmpty) return null;
      nextProps = nextProps.copy()
        ..woods.add(spots[random.nextInt(spots.length)]);
    }

    // Every end of every new pencil: a valid, static route.
    final newPortals = <int>{};
    for (final pen in made) {
      for (final tip in pen.tips) {
        final r = trace(
          board,
          nextProps,
          pen.oriented(tip),
          pen.dirOf(tip),
          canBounce: pen.canBounce,
          taped: pen.partner != null,
        );
        if (!r.valid) return null;
        // Portals: only this step's own new pairs, and only by the planned end.
        for (final portal in r.portals) {
          final isNew = portal >= props.portals.length;
          if (!isNew || pen != lead || tip != lead.tip) return null;
          newPortals.add(portal);
        }
        pen.routes[tip] = r;
      }
    }
    if (step.hole && newPortals.length != step.traversals) return null;
    final planned = lead.planned;
    if (planned.bounceAt.length < step.bounces) return null;
    // The planned escape is clear right now (for a pair: both lanes).
    for (final pen in made) {
      final r = pen.planned;
      if (!clear(r.cells, own) || nextProps.woods.any(r.cells.contains)) {
        return null;
      }
    }
    // New props must leave every earlier route unchanged (checked by
    // construction: they avoid protected cells) and every new route must not
    // run over a previous step's props other than rubbers it may turn on.
    // Score: tidy shapes, intended blocks only, varied directions.
    var score = random.nextDouble() * 2;
    for (final pen in made) {
      score -= bends(pen.cells) * (step.kind == Kind.plain ? .2 : .6);
      if (pen.cells.length == 3) score += .4;
    }
    // Penalise unplanned blocks: pencils whose planned route this one covers.
    final wanted = {for (final (t, _) in step.blocks) ...stepPens[t]!};
    for (final (i, p) in pens.indexed) {
      if (wanted.contains(i)) continue;
      if (made.any((m) => m.cells.any(p.planned.cells.contains))) {
        if (plan.steps[p.step].keepClear) return null;
        score -= 1.2;
      }
    }
    // Prefer pencils whose own route is not trivially short.
    score += min(4, planned.cells.length) * .15;
    if (step.role == 'distant') {
      final targetPen = step.blocks.isEmpty
          ? null
          : pens[stepPens[step.blocks.first.$1]!.first];
      if (targetPen != null) {
        final d =
            (targetPen.cells.last.x - made.first.cells.last.x).abs() +
            (targetPen.cells.last.y - made.first.cells.last.y).abs();
        score += d * .3;
      }
    }
    return (pens: made, props: nextProps, score: score);
  }
}

/// Link ghosts to their owners (the owner step names the ghost step).
void linkGhosts(Built built) {
  final byStep = <int, List<int>>{};
  for (final (i, p) in built.pens.indexed) {
    byStep.putIfAbsent(p.step, () => []).add(i);
  }
  for (final (s, step) in built.plan.steps.indexed) {
    if (step.kind != Kind.owner) continue;
    final owner = byStep[s]!.single;
    final ghost = byStep[step.ghost!]!.single;
    built.pens[ghost].owner = owner;
  }
}
