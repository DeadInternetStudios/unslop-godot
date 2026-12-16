# Example measurements

## Frame rate

Measured in the probe lab with Godot 4.8 stable after 3 seconds. The diagram shows the end positions, rounded to about 360 pixels for the corrected movement. See the [extracted distances](probe.json) and the [two scripts](../tests/fixtures/probe/lab/).

| Node | 30 FPS | 144 FPS | Verdict |
|---|---:|---:|---|
| Enemy | 180 pixels | 864 pixels | fail |
| Good | 359 pixels | 360.835 pixels | ok |

## Slop Arena

One line from the short scan of the original project and the scan totals after applying the review tier on a disposable copy.

```
scripts/spider.gd:1:9: error V001 `KinematicBody2D` is the Godot 3 name; Godot 4 calls it `CharacterBody2D` (extends).

29 findings (14 errors, 11 warnings, 4 advisories) in 16 scripts, 21 scenes and 1 shader.
```

The [demo walkthrough](../examples/slop-arena/README.md) lists the manual edits and the engine checks.

## Comparing releases

The [official platformer](https://github.com/godotengine/godot-demo-projects/tree/281a99f02178db944bcddef39aa694e3bfbe354a/2d/platformer) was checked on separate copies with the stable engines for 4.7.2 and 4.8. The engine comparison loaded 29 files per engine. The static check found a new warning at `game.gd:9` about the fullscreen shortcut defined at `project.godot:102`. This check does not press keys or observe a real window.

```text
Static comparison of 10 scripts, 19 scenes or resources and 0 shaders. No project files changed.

Static findings
1 new (1 warning)   ·   0 existing   ·   0 no longer reported

Engine messages on separate copies (4.7.2 → 4.8, 29 files checked on each)
0 new   ·   0 existing   ·   0 no longer reported
```

The following 11 checks were run across 363 projects from the local 4.2, 4.3 and master demo collections. The first run used their own targets. The second targeted 4.8.

```sh
rules=A002,R002,V010,V011,V014,V015,V016,V017,V021,P004,U011
node tools/scan-corpus.mjs "$HOME/.cache/unslop-godot/corpus" --only "$rules" --list
node tools/scan-corpus.mjs "$HOME/.cache/unslop-godot/corpus" --only "$rules" --godot 4.8 --list
```

| Target | Projects | Scripts | Findings | Internal errors |
|---|---:|---:|---:|---:|
| Declared | 363 | 1,064 | 0 | 0 |
| Godot 4.8 | 363 | 1,064 | 3 | 0 |

All three warnings were V015 in different copies of the 2D platformer. The counts apply only to this set of rules and projects.
