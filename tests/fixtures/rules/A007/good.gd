#! godot 4.3
@tool
extends Node

@export var speed = 10
@export_range(0.0, 1.0) var volume = 0.5
@onready var label = $Label

@rpc("any_peer")
func sync_state():
	pass

@export_group("Stats")
@export var hp = 3
@export_enum("Easy", "Hard") var level: int = 0
@export_file("*.tscn") var scene_path := ""

@warning_ignore("unused_variable")
var unused = 1
