# Paint and package Raincut

To play or edit the game, start with the [Godot project](../../skills/unslop-godot/assets/raincut/README.md). The compiled stage, runtime, original score, sound effects and art are already there.

## Repaint the shrine

The art build starts from empty Wet Pixels drawings. It needs a local Wet Pixels checkout with its Python dependencies installed. These commands assume that checkout is a sibling directory and that its environment lives in `.venv`. Use a fresh output directory so your last drawings stay intact.

```sh
PYTHONPATH="$PWD/../wet-pixels/skills/pixel/scripts" \
  ../wet-pixels/.venv/bin/python -B tools/raincut/build.py tmp/raincut-paint
```

- `fighters.py` draws four costumes and their poses. The hilt, feet and blade tip share a coordinate system relative to the foot pivot. Each stroke has one contact. Its active cel begins at 65 milliseconds, on tick 4.
- `shrine.py` paints the sky, temple gates and paving at the game resolution of 320 × 180.
- `lettering.py` draws the wordmark, app icon and bitmap typeface.
- `build.py` describes the light sources, reflective ground and actors. Wet Pixels packs the art, surface response and slope into three matching atlases.

Open the generated drawing folders in Wet Pixels to inspect individual cels. The `game/` subfolder contains only the stage, runtime, notices, lettering and icon. Copy those files into **a new starter** to try the result. Keep your gameplay scripts and audio. If you change contacts or exposure times, update the hit windows in `combat.gd` and rerun the duel tests.

## Build a local release

```sh
npm run build:raincut
npm run build:raincut -- --web --macos --binary "/Applications/Godot 4.8.app/Contents/MacOS/Godot"
```

The first command packages the editable project from the same files as the skill archive. The second runs the official Godot 4.8 stable editor on a disposable copy. It requires the matching export templates. Pass `--templates` with the full `4.8.stable` directory for a nonstandard install. Use `--out` to choose a destination. The default is the versioned folder in `dist/`.

The Web build embeds the pack, WebAssembly, splash art, audio worklets and notices into one HTML file. Open it in a recent browser with WebGL 2 and gzip stream support. The macOS step requires a Mac. It packages the signed universal app and license notices in a ZIP. Unpack it in a fresh directory, then run `codesign --verify --deep --strict Raincut.app` there. Publishing or notarizing a build is separate.

For the live tests, point `UNSLOP_ENGINE_TESTS` at Godot 4.8 and run `node --test tests/raincut.test.mjs`. Inspect the exported title, the parry and dash cues, and the pause menu in a real window. The headless tests cover interaction and rules. They cannot judge the lighting, music or timing by eye.
