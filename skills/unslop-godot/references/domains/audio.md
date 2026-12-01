# Audio

Read this when the code plays sounds or music or sets bus volumes.

## Sounds that cut each other off

An `AudioStreamPlayer` plays one sound at a time (`max_polyphony` is 1). Calling `play()` again for a coin or a footstep restarts it. Fixes, cheapest first:

1. raise `max_polyphony` on that player
2. add variation with an `AudioStreamRandomizer`
3. only if that is not enough, keep a few players and take turns

A global sound manager written for this problem is more than it needs.

## A sound that dies with its node

An enemy that plays its hit sound and calls `queue_free()` in the same frame cuts the sound off. Play it from something that survives: the level, a player node that stays, or wait with `await player.finished` before freeing.

## Positional sound

`AudioStreamPlayer` is the same everywhere. For sounds in the world use `AudioStreamPlayer2D` or `AudioStreamPlayer3D` and check `max_distance` and attenuation.

## Volume

`volume_db` is logarithmic. A slider from 0 to 1 mapped straight onto -80 to 0 gives a bad curve. Convert:

```gdscript
var bus := AudioServer.get_bus_index("Music")
AudioServer.set_bus_volume_db(bus, linear_to_db(value))
```

`db_to_linear()` goes back.

## Loops

Loop music with the loop flag in the import settings of the file. Restarting it from `finished` leaves a gap.

## Web

From 4.3 a web export plays sounds as samples by default, and bus effects do not apply to samples. Reverb and filters then do nothing and give no error. `AudioStreamPlayer.playback_type` can switch a player to stream playback, with more latency.
