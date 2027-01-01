# Raincut

A katana duel on a flooded shrine path. Three rivals stand between Reed and the far gate.

Open `project.godot` in **Godot 4.8** and press **F5**. No downloads or editor plug-ins are required. The shrine uses the Compatibility renderer. The game contains pixel violence. Turn off blood under **How to play** or **Pause**.

## Win a duel

Press **Enter** or choose **Draw blade**. You can play by clicking the three action buttons. The rivals close the distance for you.

| Control | Move |
| --- | --- |
| A / D or arrow keys | Step left or right. Reed faces the rival automatically. |
| J | Make one committed cut. A ready rival can block from the front. Dash behind a committed strike and you can cut the exposed back. |
| K | Parry a gold strike, including **Again now**. |
| Space | Dash through a red sweep. Hold a direction to choose your exit. |
| Escape or P | Pause or resume. |
| M | Toggle sound. |

Watch the bar above the rival. Press **K** on gold **Parry now** or **Again now**, and dash through red **Dash now**. When the cue turns blue and says **Cut now**, press **J**. A parry in the last three ticks breaks a longer chain early and earns bonus points.

One clean cut kills either fighter. You have one life for all three duels. If Reed falls, choose **New run** to start again at Ash Guard. **Survival** shuffles attacks and gets faster. Each mode saves its own best score in `user://raincut.cfg`.

Ash Guard opens with one slash and a 47-tick windup. Pale Fox uses a sweep then a slash. Oni King uses slash, slash, sweep, slash.

## Make one change

Open `rivals.gd`. Change the Ash Guard's `windup` from 47 to 59. Try a duel again. You just bought the player another fifth of a second to read that strike.

For a harder opening, change the first pattern from `["slash"]` to `["sweep"]`. Play before changing the test. Step 7 should fail with **Dash now**. In `shrine.plan`, replace the first `see Parry now` and `press parry` with `see Dash now` and `press dash`.

If you're working with an agent, try this request.

> Make the Ash Guard open with one red sweep instead of a slash. Run the existing playtest, show me the first step that fails, update the expected defense, then replay all three duels.

## Replay the campaign

The Unslop Godot CLI is optional for playing. With the CLI installed as `unslop`, run this from the game folder.

```sh
unslop playtest . --plan shrine.plan
```

The plan follows the same prompts a player sees. It checks pause, resume, the three victories and starting over. It runs on a temporary copy with a separate save folder. Add `--binary` with the path to Godot 4.8 if you have multiple editors.

| File | Change it to edit |
| --- | --- |
| `rivals.gd` | Roster, attack order, approach speed, timing, rain and light |
| `combat.gd` | Hit windows, movement and score at 60 ticks per second |
| `main.gd` | Input, game modes, saves, sound and the link to the stage |
| `hud.gd` | Menus, prompts and buttons |
| `sparks.gd` | Blade trails, blood and impact particles |
| `stage.tscn`, `paint.png` | Wet Pixels lighting and the painted atlas. Keep the existing frame rectangles when recoloring. |

## Credits

The game includes its own artwork, lettering and audio. The code and game assets ship under the included MIT license. The Wet Pixels runtime has its own MIT notice in `addons/wet_pixels/LICENSE`. The Unslop Godot repository includes the artwork generators in `tools/raincut`. Godot engine notices accompany the standalone builds.
