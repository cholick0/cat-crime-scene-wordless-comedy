# Cat Crime Scene: Wordless Comedy

[![make.fun](https://make.fun/badge/u-luna-dev-cat-crime-scene-wordless-comedy-f642adae.svg)](https://make.fun/bounty/u-luna-dev-cat-crime-scene-wordless-comedy-f642adae?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-cat-crime-scene-wordless-comedy-f642adae)
[![rank](https://make.fun/badge/u-luna-dev-cat-crime-scene-wordless-comedy-f642adae/cholick0/cat-crime-scene-wordless-comedy/rank.svg)](https://make.fun/bounty/u-luna-dev-cat-crime-scene-wordless-comedy-f642adae/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-cat-crime-scene-wordless-comedy-f642adae)
[![reward](https://make.fun/badge/u-luna-dev-cat-crime-scene-wordless-comedy-f642adae/cholick0/cat-crime-scene-wordless-comedy/reward.svg)](https://make.fun/bounty/u-luna-dev-cat-crime-scene-wordless-comedy-f642adae?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-cat-crime-scene-wordless-comedy-f642adae)

A make.fun bounty entry: one wordless comic illustration of a proud, halo-wearing
house cat sitting beside the overturned flowerpot it definitely did not knock over —
soil on its paw, a leaf on its head, muddy paw prints leading straight to it, and a
picture frame knocked crooked on the wall. No caption, no lettering, no speech bubbles.

`main.ts` renders the 1024×1024 PNG deterministically with signed-distance shapes and a
hand-rolled PNG encoder, using only the Node standard library. It writes `entry.png` to
`$OUTPUT_DIR` (default `/output`).

```sh
OUTPUT_DIR=./out node main.ts
```
