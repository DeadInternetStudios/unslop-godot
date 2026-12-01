#! godot 4.4
extends Node2D

# A function that also changes the parameters of the engine method it hides. Godot 4.2.2 crashed
# once on a set of fixtures that held this and bad-own-connect.gd, so both are only run on 4.4 and
# newer (see docs/phase0.md).
func set_position(x, y):  #~ T019
	position = Vector2(x, y)
