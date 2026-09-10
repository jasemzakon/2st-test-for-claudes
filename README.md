# Hexlawn

A phone-first pixel lane-defense game. Eight lanes wide, ten rows deep, one
wizard on the flagstone apron at the bottom. Goofy undead walk down from the
night; the satchel hands you a random trap or spell every few seconds; you tap
a card, then tap the lawn.

## Playing it

Open `index.html` in any browser. No build step, no server, no dependencies.
It is one self-contained file that runs from the filesystem.

## Source layout

| File | What it is |
| --- | --- |
| `hexlawn.html` | The game. Title, styles, markup and script, in that order. |
| `index.html` | Generated standalone page. Do not edit by hand. |
| `build.sh` | Wraps `hexlawn.html` in a document skeleton to produce `index.html`. |

`hexlawn.html` is the single source of truth. After changing it, run:

```sh
./build.sh
```

The fragment shape exists so the same file can be published as a hosted
artifact, which supplies its own `<!doctype>`, `<head>` and `<body>`.

## Rules as implemented

The wizard's ward starts at 100. Any walker that reaches the apron chews
through 8 ward per second until something kills it. The ward hits zero and the
run ends.

Traps are set on an empty tile. Spells are loosed from the wizard toward the
point you tap.

| Card | Effect |
| --- | --- |
| Bear trap | 65 damage to the first walker onto the tile, then holds it 2.4s |
| Burning pitch | 15 damage per second while a walker stands in it, and sets it alight |
| Frost rune | Shatters for 10 damage and freezes everything in the surrounding 3x3 |
| Bee hive | Sends stinging bees at anything within three tiles for 11 seconds |
| Arcane mine | 72 damage on its tile, 36 on each of the four tiles beside it |
| Frostbolt | 16 damage and cuts the target's pace to 42% for three seconds |
| Fireball | 34 damage plus a burn that keeps working for four seconds |
| Blast shot | Lobs onto the tapped tile: 52 damage there, 26 on each neighbour |

Three kinds of undead walk: shamblers, faster runners, and armoured brutes
from wave three onward. Each wave carries a larger budget of them, and their
health creeps up 7% per wave.
