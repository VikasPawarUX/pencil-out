# Pencil Out! · Campaign v8 (100 levels)

Every level was rebuilt by reverse construction (tool/generate_campaign.dart). The Flutter app plays this catalog; the web game keeps its own 100 levels. Open [play.html](play.html) in Chrome to play any level with the web renderer and the app's own engine (compiled to JavaScript). *Inspect paths and dependencies* shows ids, routes, blockers and the solution from any position. Screenshots are in [screens/](screens/), one per level, taken before a full hint-driven playthrough.

## Mechanic distribution

|Mechanic|Levels|Share|Target|
|---|---|---|---|
|Double-headed|73|73%|65–75%|
|Wooden blocks|51|51%|45–55%|
|Portals|67|67%|65–75%|
|Taped pencils|45|45%|40–50%|
|Ghosts|59|59%|55–65%|
|Bouncy rubbers|55|55%|50–60%|
|Portal + ghost|40|40%|35–45%|
|Portal + bounce|36|36%|30–40%|
|Ghost + bounce|36|36%|30–40%|
|Portal + ghost + bounce|22|22%|20–25%|
|Two or more bounces in one move|12|12%|10–15%|
|All six mechanics|6|6%|5–8%|

Shares are of all 100 levels, as the brief states them. A level counts a mechanic when it is on the board; the ablation check (below) confirms each one changes the solution.

## Mandatory rules

- Introductions at 1, 3, 6, 9, 12, 15 and 20, with nothing earlier: met.
- 15–19 contain a portal or a ghost; 20–100 at least one of portal/ghost/bounce; 35–100 at least two: met.
- No two consecutive levels share a mechanic combination: met.
- Every level passes, at build time: the editor validation (`levelErrors`), the rubber-compatibility check, an independent reverse-step check (`simulateMove(predecessor, move) == successor` for every planned step), forward replay, static-route checks, hint-driven play where every legal move is also safe, and 12 random-order playouts. `dart run tool/validate_campaign.dart` repeats the catalog checks, and the review capture plays every level to the end in the browser.

## Generation

43271 board plans were attempted for the 100 slots; 16913 were built completely and 5140 passed every check and joined the candidate pool. The pool sets the difficulty scale, and one board was selected per slot.

|Rejection reason|Count|
|---|---|
|no placement for chain reaction|2252145|
|no placement for branching|2095616|
|no placement for double-headed|1879567|
|no placement for converging|1632796|
|no placement for chain|1548446|
|no placement for regions|936093|
|no placement for distant|757031|
|no placement for taped pair|656681|
|no placement for ghost key|573940|
|no placement for portal route|386781|
|no placement for bounce route|306984|
|no placement for ghost|234737|
|no placement for portal and bounce route|87118|
|construction failed|26358|
|pencil with no dependency|8237|
|same dependency structure as another candidate|1751|
|mechanic without effect: holes|695|
|mechanic without effect: bounces|494|
|introduced mechanic not playable at the start|319|
|mechanic without effect: double|115|
|trivial: most pencils free|61|
|engine: rule: Pencil # head has an incompatible rubber at (x: #, y: #)|55|
|trivial: obvious order|31|
|engine: rule: Pencil # head exits portal at (x: #, y: #) and crosses portal at (x: #, y: #)|9|
|too shallow for its slot|4|

"No placement" counts single pencil placements the backtracking search abandoned, not whole boards. Boards whose constructed shape needed a mechanic it then did not use, that had a pencil with no dependency, or that a naive player could not get wrong are rejected as trivial.

## Similarity

- 100 distinct dependency-graph signatures in 100 levels (Weisfeiler–Lehman hashing over the dependency graph, labelled by mechanic and number of turns). The old campaign had 100.
- 100 distinct board geometries under all 8 rotations and reflections.
- 0 consecutive pairs share the exact same archetype set.

## Difficulty and quality

Difficulty (0–100) weights: logic depth 25, mechanic interactions 25, escape complexity 20, move availability 15, decisions 10, visual density 5. Each factor is scaled between the pool's 5th and 95th percentiles. Quality (0–100), a separate model: discoveries 25, mechanic relevance 20, originality 20, clarity 15, unlocking moments 15, efficiency 5.

|Levels|Mean difficulty|Mean quality|Old mean difficulty|Old mean quality|
|---|---|---|---|---|
|1–10|11|61|10|50|
|11–20|26|73|24|62|
|21–30|39|78|30|64|
|31–40|47|82|32|64|
|41–50|53|80|48|67|
|51–60|59|80|38|70|
|61–70|61|80|51|71|
|71–80|65|80|58|72|
|81–90|69|79|66|71|
|91–100|77|80|70|75|

▁▁▂▁▂▂▂▂▂▃▃▂▃▃▂▃▃▃▃▄▃▃▄▄▃▄▄▄▄▄▄▄▄▅▄▄▅▅▅▅▅▅▅▅▄▅▅▅▅▅▅▅▆▅▆▅▅▅▅▅▅▅▅▅▅▅▆▆▆▅▆▆▆▆▅▆▆▆▆▆▆▆▆▆▅▆▆▆▆▆▆▆▆▇▆▇▇▇▇█  (new, levels 1→100)

▁▁▁▁▂▂▂▃▂▁▂▂▃▅▁▁▅▅▄▂▂▂▄▃▂▆▃▅▃▄▃▅▃▄▂▂▅▅▄▄▃▃▆▆▃▇▆▃▆▇▅▂▅▅▃▅▄▄▂▄▅▅▆▇▄▆▅▄▄▇▇▆▆▅▅▄▇▅▆▆▆▇▇▄▃▇▇▇██▇▆▆▇▆▇▇▇▇▇  (old)

## Old and new campaign

|Measure|Old (v7)|New (v8)|
|---|---|---|
|Pencils per level|8.34|9.21|
|Longest dependency chain|4.62|5.86|
|Pencils free at the start|0.40|0.23|
|Dependencies through a portal exit|3.62|2.25|
|Dependencies after a bounce|0.00|1.67|
|Ghost keys that are themselves blocked|0.33|0.58|
|Mean naive-player mistakes|18.67|14.65|
|Levels after 8 that every naive strategy solves|1|0|
|Levels with a mechanic that changes nothing|59|0|
|Distinct dependency structures|100|100|

The old catalog is measured with the same code and on the same difficulty scale (design/campaign/old-campaign-audit.json). Its originality is fixed at 0.5 because it has no archetype labels.

## Levels

D = difficulty, Q = quality, Pct = difficulty percentile in the pool against the slot's target. Dependencies: `a ← b+c` needs both b and c gone, `|` separates a double pencil's tips, 1000+ is wood, `-` is free. Solution: H = head, T = tail. Naive = mistakes by the five naive strategies (30 = gives up).

|#|Board|Pencils|Mechanics|Archetypes|D|Q|Pct / target|Chain|Naive|Dependencies|Solution|
|---|---|---|---|---|---|---|---|---|---|---|---|
|[1](screens/1.png)|4×4 rect|3||converging|2.3|62.0|0.023 / 0.04|3|0 0 0 0 30|`0←1 1←2 2←-`|2H 1H 0H|
|[2](screens/2.png)|4×4 rect|3||interconnected regions|0.0|59.0|0.0 / 0.06|2|0 0 0 0 1|`0←1+2 1←- 2←-`|1H 2H 0H|
|[3](screens/3.png)|5×4 rect|6|double|alternative direction|10.3|66.2|0.073 / 0.05|3|1 0 0 0 30|`0←4|1 1←- 2←4 3←- 4←1+5|3 5←0|-`|1H 5T 4H 0H 2H 3H|
|[4](screens/4.png)|5×4 rect|4||branching|5.2|60.4|0.041 / 0.07|4|1 0 0 0 30|`0←1 1←3 2←0+1+3 3←-`|3H 1H 0H 2H|
|[5](screens/5.png)|4×5 rect|6|double|alternative direction|12.8|53.1|0.09 / 0.09|3|0 0 0 0 30|`0←- 1←0|4+5 2←5 3←0 4←2+3|5 5←-`|0H 5H 1H 2H 3H 4H|
|[6](screens/6.png)|5×5 shaped|5|double, wood|alternative direction, sequential chain|10.9|56.5|0.078 / 0.08|4|30 0 0 0 30|`0←4 1←-|1000 2←0+1 3←- 4←3`|1H 3H 4H 0H 2H|
|[7](screens/7.png)|5×5 shaped|7|double|alternative direction, converging|13.7|59.1|0.096 / 0.10|3|2 0 0 0 30|`0←- 1←3|2 2←4 3←- 4←6|0+2 5←0+1 6←-`|0H 3H 1H 6H 4H 2H 5H|
|[8](screens/8.png)|5×5 shaped|7|double, wood|alternative direction, sequential chain|18.2|52.6|0.128 / 0.12|4|30 0 0 0 30|`0←2 1←2 2←- 3←4|1000 4←0+1|6 5←- 6←2+1000|5`|2H 0H 1H 4H 5H 3H 6T|
|[9](screens/9.png)|5×5 rect|5|hole|branching, portal dependency|9.3|60.5|0.068 / 0.13|4|1 0 0 0 30|`0←2+3 1←0 2←3 3←- 4←-`|3H 2H 0H 1H 4H|
|[10](screens/10.png)|5×5 shaped|5|double, wood, hole|alternative direction, chain reaction, portal dependency, sequential chain|22.8|81.2|0.175 / 0.15|4|30 1 1 0 2|`0←1 1←- 2←1000|0 3←2 4←1+2`|1H 0H 2T 3H 4H|
|[11](screens/11.png)|5×5 shaped|5|double, hole|alternative direction, portal dependency|22.5|80.6|0.172 / 0.17|3|30 0 0 0 30|`0←2+3 1←3 2←4|3 3←- 4←-`|3H 2T 0H 1H 4H|
|[12](screens/12.png)|5×6 rect|6|tape|chain reaction, parallel clearance|16.7|62.3|0.114 / 0.18|4|30 0 0 0 30|`0←3+5 1←3+5 2←1 3←5 4←3 5←-`|5H 3H 1H 0H 2H|
|[13](screens/13.png)|6×5 rect|6|double, wood, hole|alternative direction, portal dependency, sequential chain|24.2|78.2|0.191 / 0.20|5|2 0 0 0 30|`0←1 1←- 2←4|1+3+1000 3←0 4←0+3 5←1`|1H 0H 3H 4H 2H 5H|
|[14](screens/14.png)|6×5 rect|6|double, wood, hole, tape|alternative direction, parallel clearance, portal dependency, sequential chain|24.8|77.6|0.197 / 0.22|4|1 1 1 1 0|`0←- 1←1000|0 2←0+1 3←0 4←1 5←1+4`|0H 1T 3H 2H 5H|
|[15](screens/15.png)|6×5 shaped|6|ghost|branching, ghost activation|14.2|61.7|0.099 / 0.22|5|30 0 0 0 30|`0←3+4+5 1←- 2←- 3←1 4←2+5 5←1+3`|1H 3H 5H 2H 4H 0H|
|[16](screens/16.png)|6×5 shaped|7|double, wood, ghost|alternative direction, ghost activation, sequential chain|26.9|66.9|0.224 / 0.24|6|30 0 0 0 30|`0←3+5 1←0+2 2←- 3←6 4←5|2 5←- 6←1000|4+5`|5H 2H 4H 6T 3H 0H 1H|
|[17](screens/17.png)|6×5 rect|7|double, hole, tape|alternative direction, parallel clearance, portal dependency|30.1|75.0|0.262 / 0.26|4|2 0 0 0 30|`0←2+4+6|1 1←5 2←1 3←4+5 4←5 5←- 6←0+1`|5H 1H 0T 2H 3H 6H|
|[18](screens/18.png)|6×5 rect|8|double, tape, ghost|alternative direction, ghost activation, parallel clearance|31.9|64.1|0.28 / 0.28|5|30 30 30 30 30|`0←4+6|3 1←7 2←0+3 3←- 4←3 5←- 6←5 7←2`|3H 5H 0T 2H 7H 1H 4H|
|[19](screens/19.png)|5×6 shaped|6|double, wood, hole|alternative direction, chain reaction, portal dependency, sequential chain|34.4|83.4|0.309 / 0.30|5|30 0 0 0 30|`0←2+5 1←4|1000 2←5 3←2 4←2+3+5 5←-`|5H 2H 3H 4H 0H 1H|
|[20](screens/20.png)|6×6 shaped|7|bounce|bounce routing, chain reaction|36.9|83.8|0.334 / 0.30|5|2 0 0 0 30|`0←- 1←3+5 2←- 3←4+5 4←2 5←2+4 6←3+4+5`|2H 4H 5H 3H 0H 1H 6H|
|[21](screens/21.png)|6×6 shaped|7|hole, tape|interconnected regions, parallel clearance, portal dependency|34.3|79.5|0.308 / 0.32|4|2 0 0 0 30|`0←4 1←0+2 2←- 3←0+2 4←- 5←4 6←0+2+3`|2H 4H 0H 3H 1H 6H|
|[22](screens/22.png)|6×6 shaped|7|bounce|bounce routing, interconnected regions|34.5|88.0|0.31 / 0.33|5|30 30 0 30 30|`0←2 1←4+5 2←- 3←0 4←5 5←0 6←2`|2H 0H 5H 4H 1H 3H 6H|
|[23](screens/23.png)|6×6 shaped|7|hole, tape|parallel clearance, portal dependency, sequential chain|36.2|78.8|0.328 / 0.34|5|1 1 1 1 30|`0←2+4 1←0+2 2←4 3←2+4+6 4←- 5←1+3 6←-`|4H 2H 0H 6H 1H 5H|
|[24](screens/24.png)|6×6 shaped|7|double, wood, ghost|alternative direction, branching, ghost activation, sequential chain|37.0|63.7|0.335 / 0.36|7|30 0 0 0 30|`0←2+5 1←3+6 2←1000|1+4 3←5 4←1 5←- 6←3+5`|5H 3H 6H 1H 4H 2T 0H|
|[25](screens/25.png)|6×6 rect|8|hole, tape, ghost|ghost activation, parallel clearance, portal dependency|27.4|81.1|0.23 / 0.23|4|0 0 0 0 30|`0←2+3 1←2+3 2←3 3←- 4←5+6 5←7 6←2+3 7←-`|3H 2H 6H 7H 5H 0H 1H|
|[26](screens/26.png)|6×6 shaped|8|hole, tape|chain reaction, parallel clearance, portal dependency|41.6|80.1|0.385 / 0.38|4|30 1 1 0 30|`0←4+6+7 1←5+7 2←6+7 3←1+5+7 4←- 5←7 6←7 7←-`|7H 5H 6H 1H 4H 0H 3H|
|[27](screens/27.png)|6×6 rect|8|bounce|bounce routing, converging|41.7|87.3|0.386 / 0.39|4|30 30 0 30 30|`0←- 1←4+5 2←5+6+7 3←0 4←- 5←- 6←0+3 7←4`|0H 4H 5H 3H 6H 7H 1H 2H|
|[28](screens/28.png)|6×6 rect|8|double, wood, hole, tape|alternative direction, parallel clearance, portal dependency, sequential chain|43.2|83.1|0.406 / 0.40|5|30 2 2 1 30|`0←4+6+7 1←4+6 2←- 3←6+7 4←5 5←2 6←7 7←2+5|1000`|2H 5H 7H 4H 0H 1H 3H|
|[29](screens/29.png)|6×6 rect|8|tape, bounce|bounce routing, interconnected regions, parallel clearance|44.2|80.7|0.42 / 0.42|4|30 2 0 2 30|`0←3+4+5 1←- 2←3 3←- 4←2+3 5←6 6←- 7←1+3+4+5`|3H 2H 6H 4H 1H 0H 7H|
|[30](screens/30.png)|6×6 shaped|9|double, wood, ghost|alternative direction, ghost activation, sequential chain|47.5|62.0|0.465 / 0.47|8|30 0 0 0 30|`0←2+5 1←4+6+8 2←5+1000|3+4 3←- 4←8 5←- 6←0+8 7←1+3+6|5 8←5+7`|5H 3H 7T 8H 4H 2T 0H 6H 1H|
|[31](screens/31.png)|6×6 shaped|8|double, hole|alternative direction, branching, portal dependency|44.7|83.9|0.426 / 0.44|6|30 1 1 0 30|`0←4 1←0+2 2←0 3←7 4←- 5←6|3 6←3+4+7 7←2`|4H 0H 2H 7H 3H 1H 5T 6H|
|[32](screens/32.png)|6×6 shaped|8|hole, tape, ghost|branching, ghost activation, interconnected regions, parallel clearance, portal dependency|46.6|84.6|0.451 / 0.45|6|1 1 1 0 30|`0←1+4 1←4 2←3+4 3←4 4←- 5←6 6←2+3+4 7←1+3+5`|4H 3H 1H 0H 6H 5H 7H|
|[33](screens/33.png)|6×6 shaped|10|double, bounce|alternative direction, bounce routing, converging|47.1|84.0|0.459 / 0.46|5|30 0 0 0 30|`0←4+5+6 1←5+7 2←0+3|1 3←6 4←5 5←9 6←- 7←- 8←6 9←6|7`|6H 7H 9H 5H 1H 4H 0H 2T 3H 8H|
|[34](screens/34.png)|6×6 rect|8|double, wood, hole|alternative direction, portal dependency, sequential chain|49.3|80.1|0.49 / 0.48|7|30 30 30 0 30|`0←1+2 1←3+4 2←1000|1 3←6+7 4←3 5←3 6←7 7←-`|7H 6H 3H 4H 1H 2T 0H 5H|
|[35](screens/35.png)|6×6 shaped|6|double, wood, hole, tape, bounce|alternative direction, combined route, parallel clearance, portal dependency, sequential chain|37.2|80.7|0.337 / 0.34|4|0 0 0 0 1|`0←2 1←1000|2 2←- 3←1 4←2 5←1+3`|2H 1T 3H 0H 5H|
|[36](screens/36.png)|6×7 shaped|9|double, wood, ghost, bounce|alternative direction, bounce routing, ghost activation, sequential chain|48.0|82.6|0.472 / 0.48|8|30 30 0 30 30|`0←1 1←2 2←5+1000|6+7 3←0+1 4←8 5←2 6←4 7←- 8←7`|7H 8H 4H 6H 2T 1H 0H 3H 5H|
|[37](screens/37.png)|7×6 shaped|9|hole, tape, ghost, bounce|bounce routing, ghost activation, parallel clearance, portal dependency|49.6|84.3|0.494 / 0.49|5|30 1 0 1 30|`0←2+6 1←2 2←- 3←7 4←8 5←0 6←2 7←0+1 8←2+6`|2H 6H 0H 8H 1H 7H 3H 5H|
|[38](screens/38.png)|7×6 rect|9|double, wood, hole, tape, ghost|alternative direction, branching, ghost activation, parallel clearance, portal dependency, sequential chain|48.8|79.6|0.484 / 0.50|6|30 2 2 2 30|`0←4 1←1000|2+3+4 2←6 3←5+7 4←- 5←6+7 6←0+4 7←0+4 8←4`|4H 0H 6H 7H 5H 2H 1T 8H|
|[39](screens/39.png)|6×7 rect|9|hole, ghost, bounce|combined route, ghost activation, interconnected regions, portal dependency|49.3|81.0|0.49 / 0.51|4|0 0 0 0 30|`0←4+5+6 1←- 2←1+4 3←- 4←- 5←3+4 6←5 7←8 8←-`|4H 1H 3H 5H 6H 8H 0H 2H 7H|
|[40](screens/40.png)|6×7 shaped|9|hole, bounce|bounce routing, interconnected regions, portal dependency|50.8|82.8|0.516 / 0.52|5|30 1 0 1 30|`0←1 1←- 2←6 3←1 4←0 5←1+3+4 6←7 7←- 8←5+7`|1H 7H 0H 3H 4H 5H 6H 2H 8H|
|[41](screens/41.png)|6×7 shaped|9|double, wood, ghost, bounce|alternative direction, bounce routing, ghost activation, sequential chain|52.7|84.6|0.547 / 0.53|7|30 0 0 0 30|`0←2 1←0+3+7 2←5+7 3←0+7 4←1|1000 5←7 6←1 7←- 8←0`|7H 5H 2H 0H 3H 1H 4H 6H 8H|
|[42](screens/42.png)|7×6 shaped|9|double, hole, ghost, bounce|alternative direction, bounce routing, ghost activation, portal dependency|52.3|80.8|0.54 / 0.53|4|30 0 0 0 1|`0←- 1←2 2←- 3←6 4←5 5←2 6←0 7←8|6 8←3+5`|2H 5H 0H 6H 3H 1H 4H 7T 8H|
|[43](screens/43.png)|6×7 shaped|10|double, hole, tape, ghost|alternative direction, ghost activation, interconnected regions, parallel clearance, portal dependency|52.8|76.2|0.549 / 0.54|5|30 30 30 0 30|`0←1+2+3+4 1←8 2←5 3←6|4 4←- 5←- 6←- 7←0+4 8←- 9←4+7`|4H 5H 8H 1H 3T 0H 7H 6H 9H|
|[44](screens/44.png)|7×6 shaped|9|double, hole, bounce|alternative direction, bounce routing, branching, portal dependency|54.2|79.1|0.575 / 0.55|5|30 0 0 0 30|`0←2+3+5+6 1←4+7+8|0 2←- 3←5 4←3 5←2|6+7 6←- 7←5+6 8←6`|6H 2H 5H 3H 4H 7H 8H 0H 1H|
|[45](screens/45.png)|7×6 rect|8|double, wood, hole, tape, ghost|alternative direction, ghost activation, parallel clearance, portal dependency, sequential chain|43.5|80.5|0.41 / 0.41|5|30 1 1 1 30|`0←1 1←6+7 2←1 3←4 4←1000|5+6 5←6+7 6←- 7←6`|6H 7H 1H 5H 4T 0H 2H|
|[46](screens/46.png)|7×6 rect|9|double, wood, hole, ghost, bounce|alternative direction, bounce routing, branching, ghost activation, portal dependency, sequential chain|53.7|80.8|0.564 / 0.57|7|30 30 1 2 30|`0←5+6 1←- 2←1 3←0+6 4←8|1+1000 5←6 6←2 7←1 8←0`|1H 2H 6H 5H 0H 8H 3H 4H 7H|
|[47](screens/47.png)|6×7 shaped|9|double, wood, tape, ghost, bounce|alternative direction, bounce routing, chain reaction, ghost activation, parallel clearance, sequential chain|54.2|78.0|0.575 / 0.58|7|30 30 1 30 30|`0←1 1←- 2←0+1|0+1+1000 3←2 4←2 5←7 6←5+7 7←0+1+2 8←4+6`|1H 0H 2H 7H 5H 4H 3H 8H|
|[48](screens/48.png)|7×6 rect|9|double, wood, hole, ghost, bounce|alternative direction, bounce routing, ghost activation, interconnected regions, portal dependency, sequential chain|56.4|78.0|0.61 / 0.59|7|30 0 0 0 30|`0←- 1←2 2←1000|4+6 3←0+1 4←5+8 5←6 6←- 7←0+3 8←6`|6H 0H 5H 8H 4H 2T 1H 3H 7H|
|[49](screens/49.png)|7×6 rect|9|double, wood, hole, tape, bounce|alternative direction, combined route, converging, parallel clearance, portal dependency, sequential chain|54.0|82.4|0.572 / 0.60|5|30 1 1 1 30|`0←1+5|1000 1←2+4 2←6 3←1+5 4←2 5←- 6←- 7←6 8←6+7`|6H 2H 4H 1H 5H 0H 3H 8H|
|[50](screens/50.png)|6×7 shaped|9|double, wood, ghost, bounce|alternative direction, bounce routing, converging, ghost activation, sequential chain|58.4|75.9|0.646 / 0.65|5|30 30 0 30 30|`0←2+3+6+8 1←4+7 2←1+1000|3+6+8 3←5 4←- 5←- 6←3+4 7←- 8←7`|4H 7H 8H 5H 3H 6H 2T 0H 1H|
|[51](screens/51.png)|7×7 shaped|10|double, wood, hole, ghost, bounce|alternative direction, combined route, converging, ghost activation, interconnected regions, portal dependency, sequential chain|53.4|77.5|0.56 / 0.60|6|30 0 0 0 30|`0←1 1←- 2←- 3←- 4←2 5←7+9|2+1000 6←5 7←0+2 8←3 9←7`|2H 1H 0H 7H 3H 9H 5H 4H 6H 8H|
|[52](screens/52.png)|7×7 shaped|11|double, tape, ghost, bounce|alternative direction, bounce routing, ghost activation, parallel clearance|56.8|83.5|0.617 / 0.61|6|30 1 1 1 30|`0←- 1←0 2←- 3←2 4←9+10|2+3 5←8+10 6←0+2 7←1+3 8←9+10 9←4 10←0+2+6`|2H 0H 1H 4T 6H 10H 9H 8H 5H 7H|
|[53](screens/53.png)|7×7 shaped|12|double, hole, tape, ghost, bounce|alternative direction, bounce routing, ghost activation, parallel clearance, portal dependency|63.8|73.8|0.731 / 0.61|5|30 1 1 0 30|`0←5+6 1←0 2←7 3←8+9 4←3 5←7 6←- 7←10 8←- 9←8+10|2+6 10←- 11←6`|6H 8H 10H 7H 5H 0H 9H 3H 1H 2H 11H|
|[54](screens/54.png)|7×7 shaped|10|double, wood, hole, tape, ghost|alternative direction, chain reaction, ghost activation, parallel clearance, portal dependency, sequential chain|58.5|84.2|0.648 / 0.62|7|30 2 2 0 30|`0←2+3+5 1←8 2←7+9 3←8+9 4←2+3 5←6 6←- 7←8+1000|5+6 8←5+6+7 9←6+8`|6H 5H 7T 8H 9H 2H 0H 1H 4H|
|[55](screens/55.png)|7×7 rect|10|double, hole, tape, ghost, bounce|alternative direction, bounce routing, ghost activation, interconnected regions, parallel clearance, portal dependency|64.3|77.1|0.739 / 0.48|4|30 1 1 1 30|`0←6 1←2 2←- 3←4 4←- 5←2+4 6←2+4+5 7←8+9|6 8←9 9←1+3+5`|2H 4H 5H 6H 1H 9H 0H 7T 8H|
|[56](screens/56.png)|7×7 shaped|10|double, wood, tape, ghost, bounce|alternative direction, bounce routing, ghost activation, interconnected regions, parallel clearance, sequential chain|57.6|77.7|0.633 / 0.64|7|30 0 0 0 30|`0←4+5 1←0 2←6+9 3←7+9 4←2+3|8+1000 5←4 6←9 7←9 8←6+7 9←-`|9H 6H 7H 2H 4H 5H 0H 1H 8H|
|[57](screens/57.png)|7×7 shaped|10|double, wood, hole, bounce|alternative direction, combined route, interconnected regions, portal dependency, sequential chain|58.2|81.5|0.642 / 0.64|3|30 0 0 0 30|`0←2+4+5 1←- 2←4+5|3 3←1 4←- 5←- 6←- 7←5+1000|8+9 8←1 9←5+6`|5H 1H 4H 2H 6H 8H 9H 0H 3H 7T|
|[58](screens/58.png)|7×7 shaped|10|double, wood, hole, tape, ghost, bounce|alternative direction, bounce routing, branching, ghost activation, parallel clearance, portal dependency, sequential chain|59.1|79.6|0.657 / 0.65|8|30 1 1 0 30|`0←6+7 1←- 2←1 3←0+2 4←7 5←1+8 6←2 7←2|8+1000 8←3+4 9←1+5`|1H 2H 7H 6H 0H 3H 8H 5H 9H|
|[59](screens/59.png)|7×7 shaped|10|double, wood, hole, ghost|alternative direction, ghost activation, interconnected regions, portal dependency, sequential chain|59.9|81.6|0.667 / 0.66|8|30 0 0 0 30|`0←4+5+9 1←3+6+8 2←6 3←8 4←1+3 5←9 6←1000|5+7+8 7←5+8 8←- 9←8`|8H 3H 9H 5H 7H 6T 1H 4H 0H 2H|
|[60](screens/60.png)|7×7 shaped|10|ghost, bounce|bounce routing, converging, ghost activation|60.3|84.4|0.676 / 0.66|6|30 30 0 30 30|`0←- 1←- 2←- 3←4+5 4←0+1+2 5←- 6←7 7←1+3 8←4+6 9←1+3+7`|1H 0H 2H 4H 5H 3H 7H 6H 8H 9H|
|[61](screens/61.png)|7×7 rect|10|double, wood, hole, bounce|alternative direction, bounce routing, portal dependency, sequential chain|58.7|80.2|0.65 / 0.67|7|30 1 0 1 30|`0←4+7 1←6+7 2←8 3←- 4←7 5←2|8+1000 6←- 7←3|1+6 8←0 9←6`|6H 3H 7H 4H 0H 8H 2H 1H 5H 9H|
|[62](screens/62.png)|7×7 shaped|10|double, wood, ghost, bounce|alternative direction, bounce routing, branching, ghost activation, sequential chain|60.3|77.3|0.676 / 0.68|9|30 30 0 30 30|`0←2+6+9 1←5 2←6+9 3←1+1000|0+2+4 4←0 5←7 6←9 7←3 8←2+7 9←-`|9H 6H 2H 0H 4H 3T 7H 5H 1H 8H|
|[63](screens/63.png)|7×7 shaped|10|double, wood, hole, tape, ghost|alternative direction, branching, ghost activation, parallel clearance, portal dependency, sequential chain|61.7|82.1|0.699 / 0.68|7|30 30 30 1 30|`0←2+9 1←4+7 2←9 3←6 4←8 5←4+6+7 6←- 7←4 8←6 9←1000|6+7+8`|6H 8H 4H 7H 9T 1H 0H 3H 5H|
|[64](screens/64.png)|7×7 shaped|10|hole, tape, ghost, bounce|bounce routing, converging, ghost activation, interconnected regions, parallel clearance, portal dependency|60.6|85.1|0.682 / 0.69|7|30 30 30 2 30|`0←4 1←8 2←0 3←7 4←3+5+6+7 5←8 6←9 7←- 8←7 9←7+8`|7H 8H 9H 3H 5H 4H 0H 1H 2H|
|[65](screens/65.png)|7×7 shaped|10|double, wood, hole, tape, ghost|alternative direction, ghost activation, parallel clearance, portal dependency, sequential chain|52.8|74.4|0.549 / 0.55|6|30 1 1 0 30|`0←6 1←- 2←0 3←1 4←2 5←1 6←- 7←0+2+4 8←0+3+4 9←7+8|1000`|1H 3H 6H 0H 2H 4H 7H 5H 9H|
|[66](screens/66.png)|7×7 shaped|11|double, tape, ghost, bounce|alternative direction, bounce routing, converging, ghost activation, parallel clearance|62.5|82.4|0.71 / 0.70|7|30 30 0 30 30|`0←4+8+9 1←9 2←1+3+4 3←4 4←1 5←6+8 6←10 7←2+5 8←5+6|9 9←10 10←-`|10H 9H 1H 4H 8T 3H 6H 2H 0H 7H|
|[67](screens/67.png)|7×7 shaped|11|hole, bounce|combined route, portal dependency, sequential chain|63.7|87.8|0.728 / 0.71|9|30 30 30 30 30|`0←3+5 1←0 2←5 3←2 4←1 5←- 6←7 7←8 8←1+4 9←1 10←1+4+8`|5H 2H 3H 0H 1H 4H 8H 7H 6H 9H 10H|
|[68](screens/68.png)|7×7 shaped|11|double, wood, hole, tape, ghost, bounce|alternative direction, combined route, ghost activation, parallel clearance, portal dependency, sequential chain|68.3|75.8|0.794 / 0.71|6|30 1 0 1 30|`0←4 1←5+7|1000 2←- 3←0+8 4←- 5←3 6←3+5 7←10 8←10 9←8+10 10←2`|2H 10H 8H 4H 0H 3H 5H 1H 6H 9H|
|[69](screens/69.png)|7×7 shaped|11|double, wood, ghost, bounce|alternative direction, bounce routing, ghost activation, interconnected regions, sequential chain|63.4|79.3|0.723 / 0.72|6|30 30 0 30 30|`0←- 1←0|2+5+9 2←1|1000 3←7 4←6+9+10 5←8 6←9+10 7←- 8←9+10|7 9←1+2+5 10←-`|7H 10H 0H 1H 2H 8T 5H 9H 6H 3H 4H|
|[70](screens/70.png)|7×7 rect|11|double, hole, tape, ghost|alternative direction, branching, ghost activation, parallel clearance, portal dependency|60.9|78.8|0.687 / 0.72|6|30 30 30 0 30|`0←5+8+9 1←4 2←8+9 3←7+9 4←6+10|0+2+3 5←9 6←5+7+8 7←9 8←5 9←- 10←6+7+8`|9H 7H 5H 8H 0H 2H 4T 6H 1H 10H|
|[71](screens/71.png)|7×7 shaped|11|double, hole, tape, ghost, bounce|alternative direction, bounce routing, ghost activation, parallel clearance, portal dependency|66.4|80.7|0.768 / 0.73|6|30 1 1 1 0|`0←4 1←- 2←- 3←1+2 4←1 5←2 6←0+3 7←0+3 8←1+4 9←10|8 10←4+5+6`|1H 2H 3H 4H 0H 5H 10H 7H 8H 9H|
|[72](screens/72.png)|7×7 rect|11|double, wood, hole, bounce|alternative direction, bounce routing, interconnected regions, portal dependency, sequential chain|63.8|79.2|0.731 / 0.74|7|30 30 0 30 30|`0←- 1←4 2←- 3←2 4←0 5←1|7 6←8+10 7←0+4 8←3+1000|10 9←10 10←1+5`|0H 4H 1H 2H 5H 10H 8T 3H 6H 7H 9H|
|[73](screens/73.png)|7×7 shaped|11|double, wood, hole, ghost, bounce|alternative direction, bounce routing, ghost activation, portal dependency, sequential chain|64.6|80.7|0.744 / 0.74|9|30 30 1 2 30|`0←3 1←2 2←6+8 3←9|0+1000 4←1+5 5←1 6←8 7←3 8←- 9←2+4+5 10←9`|8H 6H 2H 1H 5H 4H 9H 3H 0H 7H 10H|
|[74](screens/74.png)|7×7 rect|11|double, hole, ghost|alternative direction, ghost activation, interconnected regions, portal dependency|65.4|82.3|0.754 / 0.75|8|30 1 1 0 30|`0←- 1←0 2←0 3←5+6 4←1 5←- 6←7|5+8+9 7←1+4 8←1 9←0+2+3 10←5+8+9`|0H 1H 5H 2H 4H 7H 6H 3H 8H 9H 10H|
|[75](screens/75.png)|7×7 shaped|9|double, hole, ghost, bounce|alternative direction, bounce routing, branching, ghost activation, portal dependency|58.3|81.9|0.644 / 0.64|5|0 0 0 0 30|`0←6+7 1←- 2←7+8|1+3 3←1 4←2+5 5←1+2+3+6 6←7 7←- 8←5+6`|1H 3H 2T 7H 6H 5H 0H 4H 8H|
|[76](screens/76.png)|7×7 shaped|11|double, wood, hole, ghost|alternative direction, converging, ghost activation, portal dependency, sequential chain|65.9|80.5|0.761 / 0.76|8|30 30 30 0 30|`0←4+8 1←5+6+9 2←3+7 3←7 4←3 5←- 6←3+4|10+1000 7←8+9+10 8←9+10 9←10 10←-`|10H 9H 8H 7H 3H 4H 5H 6H 0H 1H 2H|
|[77](screens/77.png)|7×7 shaped|11|hole, ghost, bounce|bounce routing, ghost activation, interconnected regions, portal dependency|66.8|77.2|0.775 / 0.77|6|30 30 30 0 30|`0←3+4+5 1←8+9 2←3 3←- 4←3+5 5←3 6←0+7 7←0+10 8←9 9←- 10←-`|3H 5H 9H 4H 0H 8H 10H 7H 1H 2H 6H|
|[78](screens/78.png)|7×7 shaped|11|double, wood, hole, tape, ghost|alternative direction, ghost activation, interconnected regions, parallel clearance, portal dependency, sequential chain|66.9|79.6|0.776 / 0.77|6|30 0 0 0 30|`0←1+2|1000 1←4+6+9+10 2←1+7+8 3←1 4←- 5←9 6←10 7←5+6 8←9+10 9←10 10←-`|10H 9H 6H 5H 4H 1H 7H 2H 0H 3H|
|[79](screens/79.png)|7×7 shaped|11|double, wood, hole, tape, ghost, bounce|alternative direction, combined route, converging, ghost activation, parallel clearance, portal dependency, sequential chain|67.1|75.1|0.778 / 0.78|7|30 0 0 0 30|`0←- 1←7 2←0+1 3←1000|0+1+2 4←- 5←4 6←8+10 7←- 8←1+4+10 9←10 10←3+7`|0H 4H 7H 1H 2H 3T 10H 8H 6H 9H|
|[80](screens/80.png)|7×7 rect|11|hole, bounce|bounce routing, converging, portal dependency|64.2|81.6|0.737 / 0.78|4|30 30 0 30 30|`0←2+7 1←- 2←- 3←- 4←- 5←1+3 6←1+3 7←- 8←7+9+10 9←0+4 10←-`|1H 3H 7H 2H 0H 4H 9H 10H 5H 6H 8H|
|[81](screens/81.png)|7×8 shaped|12|double, wood, tape, ghost, bounce|alternative direction, bounce routing, ghost activation, parallel clearance, sequential chain|68.0|81.6|0.788 / 0.79|7|30 0 0 0 30|`0←1+3+4 1←0+4|3 2←3+4+5 3←- 4←- 5←3 6←8+11 7←4+5 8←4+11 9←1+5+6|10+1000 10←11 11←0+2`|3H 4H 5H 1T 0H 11H 8H 6H 7H 9H 10H|
|[82](screens/82.png)|8×7 shaped|12|double, wood, ghost, bounce|alternative direction, bounce routing, ghost activation, sequential chain|67.9|78.1|0.787 / 0.80|10|30 30 0 30 30|`0←- 1←5+9 2←8 3←1 4←8+10+11 5←9 6←1|10+1000 7←0 8←7 9←7+8 10←1+6+9 11←10`|0H 7H 8H 9H 5H 1H 6H 10H 11H 2H 3H 4H|
|[83](screens/83.png)|7×8 rect|12|double, hole, tape, ghost, bounce|alternative direction, bounce routing, branching, ghost activation, interconnected regions, parallel clearance, portal dependency|71.0|79.0|0.83 / 0.80|5|30 2 2 2 30|`0←5 1←5+6 2←4 3←4 4←1|8+9+11 5←- 6←5 7←8 8←5+6+10 9←8+11 10←5 11←-`|5H 6H 1H 4H 10H 8H 11H 0H 2H 3H 9H|
|[84](screens/84.png)|8×7 shaped|12|double, wood, hole, tape, ghost|alternative direction, ghost activation, parallel clearance, portal dependency, sequential chain|69.3|79.9|0.806 / 0.81|9|30 2 2 0 30|`0←2 1←0+2 2←- 3←10+11 4←2+3+5 5←2 6←7+8|1000 7←8 8←1+4 9←11 10←11 11←2+5`|2H 5H 11H 0H 10H 3H 1H 8H 7H 6H 9H|
|[85](screens/85.png)|7×8 shaped|10|double, wood, hole, tape, bounce|alternative direction, bounce routing, converging, parallel clearance, portal dependency, sequential chain|60.1|79.1|0.671 / 0.66|6|30 30 2 30 30|`0←- 1←2+3 2←- 3←- 4←5 5←8+1000|0+3 6←9 7←2 8←6 9←1+4`|2H 3H 0H 5T 1H 9H 6H 7H 8H|
|[86](screens/86.png)|8×7 rect|12|double, wood, hole, ghost, bounce|alternative direction, bounce routing, ghost activation, portal dependency, sequential chain|72.0|78.9|0.845 / 0.82|8|30 30 30 0 30|`0←5+9+1000|1+2 1←2 2←4+6+11 3←2+4 4←- 5←0 6←11 7←- 8←5 9←7 10←1 11←4|7+9+10`|4H 11H 6H 2H 1H 0T 5H 7H 3H 8H 9H 10H|
|[87](screens/87.png)|8×7 shaped|12|double, ghost, bounce|alternative direction, bounce routing, converging, ghost activation|69.2|80.4|0.805 / 0.83|5|30 0 0 0 30|`0←- 1←6+8|4 2←- 3←0+2 4←0 5←2 6←0+1+9 7←11|9 8←- 9←3 10←0+4 11←0+1+6+8`|0H 2H 4H 1T 3H 9H 6H 8H 5H 7T 10H 11H|
|[88](screens/88.png)|7×8 shaped|12|double, wood, hole, tape, ghost, bounce|alternative direction, bounce routing, ghost activation, parallel clearance, portal dependency, sequential chain|74.2|74.2|0.869 / 0.83|7|30 30 2 2 30|`0←- 1←0 2←5 3←11 4←0 5←10 6←0+3|1000 7←2+4 8←2+5 9←4 10←- 11←2+5+8+10`|0H 4H 10H 5H 2H 7H 11H 3H 1H 6H 9H|
|[89](screens/89.png)|7×8 shaped|12|hole, tape, bounce|combined route, converging, parallel clearance, portal dependency|70.5|83.5|0.824 / 0.84|5|30 30 30 30 30|`0←7+10 1←4+11 2←5+8+11 3←0+1+2 4←11 5←- 6←4+7+8+9 7←- 8←9 9←- 10←9+11 11←9`|9H 11H 4H 7H 8H 10H 0H 5H 2H 3H 6H|
|[90](screens/90.png)|7×8 shaped|12|hole, tape, ghost|ghost activation, parallel clearance, portal dependency, sequential chain|72.0|75.7|0.845 / 0.84|9|30 30 30 0 30|`0←7+10 1←8 2←3 3←- 4←9 5←2 6←1+8 7←8+10 8←4 9←3+5 10←- 11←3+5+9`|3H 10H 2H 5H 9H 4H 8H 7H 0H 6H 11H|
|[91](screens/91.png)|8×7 rect|12|hole, ghost, bounce|bounce routing, ghost activation, interconnected regions, portal dependency|75.6|85.6|0.884 / 0.86|6|2 2 1 1 30|`0←- 1←0 2←4+6+9 3←0 4←3+5+8+9+10+11 5←11 6←- 7←4+6 8←9+10 9←- 10←- 11←8+9+10`|9H 10H 0H 6H 8H 11H 3H 5H 4H 1H 2H 7H|
|[92](screens/92.png)|7×8 shaped|12|double, wood, ghost, bounce|alternative direction, bounce routing, ghost activation, sequential chain|73.8|78.5|0.865 / 0.87|11|30 0 0 0 30|`0←4+5+9 1←2 2←7 3←10+11 4←1000|5+9 5←9 6←1 7←- 8←4 9←10 10←1+6 11←4+8+9`|7H 2H 1H 6H 10H 9H 5H 4T 8H 11H 0H 3H|
|[93](screens/93.png)|7×8 rect|12|hole, bounce|bounce routing, converging, portal dependency|73.7|81.9|0.864 / 0.87|5|30 30 30 0 30|`0←- 1←0 2←5+7+10 3←- 4←1+2 5←8 6←1+3+4+5 7←- 8←- 9←7+8 10←- 11←8+10`|8H 5H 7H 10H 0H 1H 2H 3H 4H 6H 9H 11H|
|[94](screens/94.png)|7×8 rect|12|double, wood, hole, ghost|alternative direction, ghost activation, portal dependency, sequential chain|77.1|80.1|0.901 / 0.88|11|30 30 30 0 30|`0←1 1←- 2←0+1 3←2+1000|4 4←7+8+9 5←2 6←11 7←8+9 8←9 9←10+11 10←2+5 11←10`|1H 0H 2H 5H 10H 11H 9H 8H 7H 4H 3T 6H|
|[95](screens/95.png)|7×8 shaped|11|double, wood, hole, tape, ghost, bounce|alternative direction, combined route, ghost activation, parallel clearance, portal dependency, sequential chain|63.9|82.6|0.733 / 0.74|6|30 1 1 1 30|`0←9+10 1←6 2←1+5 3←- 4←2 5←4+6+1000|7 6←3 7←- 8←9+10 9←2+3 10←3+6`|3H 6H 1H 7H 5T 2H 9H 0H 4H 8H|
|[96](screens/96.png)|7×8 shaped|12|double, hole, tape, bounce|alternative direction, bounce routing, interconnected regions, parallel clearance, portal dependency|76.8|81.4|0.897 / 0.90|4|30 1 1 1 30|`0←1 1←2 2←- 3←4+5+6 4←1+5+6 5←- 6←- 7←6+8+9 8←11|6 9←1+5+8 10←11 11←-`|5H 6H 8T 2H 1H 4H 9H 11H 0H 3H 10H|
|[97](screens/97.png)|8×7 rect|12|double, wood, hole, ghost|alternative direction, ghost activation, portal dependency, sequential chain|77.1|70.9|0.901 / 0.90|10|30 30 30 0 30|`0←1000|1+3 1←8+9 2←3+5 3←- 4←7 5←2+3|11 6←4 7←2 8←9 9←4+6 10←11 11←-`|3H 11H 5T 2H 7H 4H 6H 9H 8H 1H 0T 10H|
|[98](screens/98.png)|8×7 shaped|12|double, wood, hole, tape, bounce|alternative direction, bounce routing, branching, parallel clearance, portal dependency, sequential chain|78.2|81.6|0.91 / 0.91|8|30 2 1 1 30|`0←1+2 1←2 2←3+10 3←10 4←7+11 5←8+11 6←1 7←11|0+4+1000 8←1+6 9←1+3 10←- 11←2+3+6+10`|10H 3H 2H 1H 6H 11H 7H 8H 0H 4H 9H|
|[99](screens/99.png)|8×7 shaped|12|double, wood, hole, tape, ghost|alternative direction, branching, ghost activation, interconnected regions, parallel clearance, portal dependency, sequential chain|76.9|79.2|0.899 / 0.92|8|30 0 0 0 30|`0←5+9 1←- 2←3+4+5 3←8 4←1 5←- 6←0+1+4+5 7←6+1000|8+9 8←1+4 9←1+3 10←0+6 11←5+7`|5H 1H 4H 8H 3H 9H 0H 6H 7T 2H 10H|
|[100](screens/100.png)|8×8 rect|13|double, wood, hole, tape, ghost, bounce|alternative direction, bounce routing, converging, ghost activation, parallel clearance, portal dependency, sequential chain|97.5|78.1|0.998 / 1.00|7|30 30 30 30 30|`0←1+8 1←0+1000|2+5+9+11 2←- 3←8+12 4←2+8 5←9+11 6←0+1+2 7←0+8 8←2 9←- 10←9 11←- 12←0+7+8`|2H 8H 9H 11H 5H 1T 0H 6H 12H 3H 4H 10H|
## Rules the campaign is built on

These are the app engine's rules (lib/src/puzzle.dart), which the generator mirrors (tool/campaign/geometry.dart `trace`) and then checks against the engine itself:

- A tapped pencil slides along its tip's ray to the board edge. Gaps in a shaped board can be crossed. A blocked slide costs a heart. Tapping a locked ghost does nothing and costs nothing.
- Portals work both ways and once only: a pair closes after its first transit. A move uses at most one portal and keeps its heading through it. Taped pencils pass over portals.
- Rubbers turn a straight, untaped pencil 90° in the rubber's cell ('/' or '\'). Curved or taped pencils are stopped by a rubber ("incompatible rubber").
- A ghost blocks like any pencil until its owner leaves, then wakes.
- Wood never moves.

**How the generator guarantees the compatibility rules in every reachable state ("static routes").** Each portal pair is used by exactly one pencil end, and no other route touches its mouths. Portals, rubbers and wood are never placed on the cells of a route that is already traced, so pencils only ever block routes, never change them. Every route is therefore the same in every state. That makes compatibility (only straight pencils meet rubbers; taped pencils meet no portal or rubber), checked once on the static routes, hold in all states. It also makes the puzzle monotone: every legal move is safe, there are no traps, and the hint is always correct. The engine check confirms this at every state of the hint path (`safeMoves == freeMoves`).

**Inconsistencies found and resolved**

- The app had the bounce engine but did not draw rubbers or animate bounces. Rubbers are now baked (`bounce-<id>` layers) and drawn, and bounced pencils follow their route, including turns after a portal, with a squash, sound and haptic.
- The tutorial schedule in the app (portal 10, tape 15, ghost 20) did not match the brief. It is now portal 9, tape 12, ghost 15 and rubber 20, with a rubber tip in all 20 languages.
- `hand: 'rubber'` in level JSON is read as the legacy wood tutorial. New levels use `bounce` for the rubber introduction.
- Introductions (3, 6, 9, 15, 20) open with the new piece playable, so each tip points at a real move. The way out without the new piece is blocked: a pencil on a double's head side or on the straight line past a portal or rubber, or wood on one end. On 9 and 20 that pencil is there only to show why the portal or rubber is needed. Levels 1–2 keep pencils of at most three cells, because their escape clips are pre-baked.
- A tip shown only because its feature is still unseen (for example the rubber tip for a save that skipped level 20) now waits for a board where the feature can be played, instead of pointing at another pencil.
- App bugs found while testing the new boards, and fixed: warped pencils (bent pencils escaping, and now bounces) were drawn at the wrong size whenever the detail atlas was decoded below its baked density; a queued tap released during an escape could modify the escape list while it was being iterated (crash); levels 1–2 named only five pencil colours for accessibility (crash with colours 5–7).
- The level 1–2 art bakes (bake_prototype.mjs, bake_escape.mjs) read the web game's catalog; they now read the mobile catalog like the main bake.
- The pilot validator only traced routes from the start state. The generator adds the static-route checks above and per-state hint checks.

## Player progress

Saves now record the catalog version (`campaign: 8`). A save from the old catalog keeps everything: stars by level number, the unlock frontier, hints, settings and seen tips. Nothing is reset; the rubber tip shows once when first met. Backups of the replaced catalogs are in design/review/backup/ (flutter-v7.json, web-v7.json).

## Limitations

- Static routes rule out some ideas the engine allows: a portal closing to change another pencil's route, two pencils sharing one portal, or a rubber placed after a route was planned. That trade buys guaranteed compatibility and trap-free boards.
- Difficulty and quality are models, calibrated on the candidate pool, not on playtests. The naive players are simulations of simple strategies.
- Monotone boards have no dead ends, so mistakes only cost hearts; difficulty comes from reading routes and order, not from avoiding traps.
- The rubber art is the source game's eraser laid at 45°, not a purpose-made asset. The review page draws its own stripe cue.
- The web game still plays the old catalog (by decision); play.html uses the web renderer with the app's engine compiled to JavaScript.

