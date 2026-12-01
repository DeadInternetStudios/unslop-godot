#! godot 4.3
extends Node

class Marker extends Node2D:
	var position = Vector2.ZERO  #~ T009
	var hp = 3

class Lonely extends Node2D:
	var rotation = 0.0  #~ T009

class Plain:
	var name = "a plain object has no name of its own"
	var position = Vector2.ZERO
