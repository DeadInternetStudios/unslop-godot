#! godot 4.3
@tool
extends Node

@export var speed = 5
@export var lives: int = 3
@export_range(0, 10) var span: float = 1.0
@export var target_path: NodePath
@export var names: Array[String] = []
@onready var label = $Label
@onready var timer: Timer = $Timer
var health = 10:
	set = set_health
master var net_hp = 3  #~ V002
puppet var net_pos = Vector2()  #~ V002

func set_health(value):
	health = value

remote func sync_position(p):  #~ V002
	pass

func _ready():
	await get_tree().create_timer(1.0).timeout
	await get_tree().process_frame
