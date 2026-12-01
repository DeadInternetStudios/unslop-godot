#! godot 4.3
@tool
extends Node

@export var speed = 5
@export var lives: int = 3
@export_range(0, 10) var span = 1.0
@export var target_path: NodePath
@onready var label = $Label
@onready var timer: Timer = $Timer
var health = 10:
	set = set_health

# export var old_note = 1   (a comment that mentions the old keyword)
var export_count = 2
var tool_name = "export onready tool"

func set_health(value):
	health = value

@rpc("any_peer")
func sync_position(p):
	pass

func _ready():
	await get_tree().create_timer(1.0).timeout
	await get_tree().process_frame
