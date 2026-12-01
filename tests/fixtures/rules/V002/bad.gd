#! godot 4.3
tool  #~ V002
extends Node

export var speed = 5  #~ V002
export(int) var lives = 3  #~ V002
export(float, 0, 10) var span = 1.0  #~ V002
export(NodePath) var target_path  #~ V002
export(Array, String) var names = []  #~ V002
onready var label = $Label  #~ V002
onready var timer: Timer = $Timer  #~ V002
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
