"""Repaint Raincut and compile its Godot stage with a local Wet Pixels checkout.

Run in a new output directory. Game code, music and interface are independent.
No original third-party art is read by this build.
"""
import argparse
import json
from pathlib import Path
import shutil

from wet_pixels import stage
from fighters import draw_fighter, BONE, GOLD, WHITE, ICE, RED, FLAME
from shrine import sky, gate, pave, WIDTH, HEIGHT, HORIZON, LAMP
from lettering import paint_letters


def layout(root):
    sky(root)
    gate(root)
    pave(root)
    actors = [{
        "name": "shrine", "at": [160, 119], "source": "gate",
        "material": "wood", "inks": {LAMP: "light", "#ff512e": [0.2, 0.7, 0]},
    }]
    for name, x, foe in [("reed", 91, False), ("oni", 229, True)]:
        clips = draw_fighter(root, name, foe)
        if foe:
            for rival in ("ash", "ghost"):
                actions = draw_fighter(root, rival, rival)
                clips.update({f"{rival}-{key}": value for key, value in actions.items()})
        actors.append({
            "name": name, "at": [x, 134 + int(foe)], "flip": foe,
            "clips": clips, "material": "cloth",
            "inks": {WHITE: "light", ICE: [0.8, 0.73, 0.22], GOLD: [0.6, 0.33, 0.35],
                     BONE: [0.31, 0.31, 0.12], RED: [0.4, 0.42, 0.2], FLAME: [0.5, 0.55, 0.15]},
        })
    lights = [
        {"name": name, "at": [x, 119], "height": 52, "power": 2.45, "range": 92,
         "color": "#ff4724", "glow": 0.31, "draggable": False}
        for name, x in [("east", 60), ("west", 259)]
    ]
    lights += [
        {"name": "moon", "at": [159, 122], "height": 65, "power": 1.7,
         "range": 136, "color": "#ff3934", "glow": 0, "draggable": False},
        {"name": "rim", "at": [145, 153], "height": 56, "power": 1.85,
         "range": 192, "color": "#90cdff", "glow": 0, "draggable": False},
        {"name": "contact", "at": [160, 137], "height": 20, "power": 0,
         "range": 69, "color": "#ffeab4", "glow": 0, "draggable": False},
    ]
    return {
        "size": [WIDTH, HEIGHT], "horizon": HORIZON,
        "hour": 19.5, "wet": 0.96, "rain": 0.47, "wind": -0.46, "mist": 0.05,
        "interactive": False, "interaction": {"surface": "ground", "area": [4, 123, 312, 24]},
        "ground": {"source": "stone", "material": "stone"},
        "backdrop": {"source": "sky", "distant": True, "material": [0, 0.19, 0],
                     "inks": {ink: [0, 0.55, 0] for ink in (
                         "#ff7652", "#ff543e", "#f83e37", "#ff6047", "#fb6342", "#d44444", "#9f3b4a")}},
        "actors": actors, "lights": lights,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path, help="New folder for drawings, source plan and Godot stage")
    args = parser.parse_args()
    root = args.out.resolve()
    root.mkdir(parents=True)
    spec = layout(root)
    plan = root / "plan.json"
    plan.write_text(json.dumps(spec, indent=2) + "\n", encoding="utf-8")
    result = stage.build(plan, root / "compiled")
    # Keep compiler receipts, editor plugins and demo scenes out of the game.
    game = root / "game"
    game.mkdir()
    paint_letters(root, game)
    compiled = root / "compiled"
    for filename in stage.compiled_files(compiled):
        shutil.copyfile(compiled / filename, game / filename)
    runtime = Path("addons/wet_pixels")
    (game / runtime).mkdir(parents=True)
    shutil.copyfile(Path(stage.__file__).parent / runtime / "LICENSE", game / runtime / "LICENSE")
    for file in sorted((compiled / runtime).iterdir()):
        if file.is_file() and (file.name.startswith("stage") or file.name in {"LICENSE", "SPRITE_FUSION_LICENSE.txt"}):
            shutil.copyfile(file, game / runtime / file.name)
    print(f"Compiled {result['atlas']} atlas to {game}")


if __name__ == "__main__":
    main()
