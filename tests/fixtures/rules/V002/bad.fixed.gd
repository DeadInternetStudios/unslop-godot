#! godot 4.3
@tool
extends Node

@export var speed = 5
@export var lives: int = 3
export(float, 0, 10) var span = 1.0  #~ V002
@export var target_path: NodePath
@export var names: Array[String] = []
@onready var label = $Label
@onready var timer: Timer = $Timer
var health = 10 setget set_health  #~ V002
master var net_hp = 3  #~ V002
puppet var net_pos = Vector2()  #~ V002

func set_health(value):
	health = value

remote func sync_position(p):  #~ V002
	pass

func _ready():
	yield(get_tree().create_timer(1.0), "timeout")  #~ V002
	yield(get_tree(), "idle_frame")  #~ V002
