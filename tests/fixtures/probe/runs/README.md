What `unslop-godot probe --raw <folder>` printed for `../lab`, on Godot 4.2.2 and on Godot 4.7.2:
one file per engine run (`frame-a` 30 fps, `frame-b` 144 fps, `physics-a` and `physics-b` at 60 fps
with 30 and 120 physics ticks per second, `control` the 30 fps run again). The tests read them
instead of starting an engine. The samples of the two versions are the same, line for line.
