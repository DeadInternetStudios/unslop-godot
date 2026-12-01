#! godot 4.3
extends Node

# `var a := n` is refused, because `n` has no declared type. A RigidBody2D is behind it, though,
# and Godot types `a` with that class anyway: the lines below that read `a` are accepted. The same
# goes for a call to a function without `->` that returns a node (measured on 4.2.2 and 4.7.2).
# Once the fix writes `=`, `a` is a Variant, so those lines are refused in the next pass.

func make_body():
	return RigidBody2D.new()

func _ready():
	var n = RigidBody2D.new()
	var a := n  #~ T001
	var z := a
	var s := a.name
	var m := a.mass
	var body := make_body()  #~ T001
	var copy := body.duplicate()
	print(z, s, m, copy)
