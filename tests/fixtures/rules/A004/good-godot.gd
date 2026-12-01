#! godot 4.3
extends Node2D

@export var speed := 200.0

func _process(delta):
	position += Vector2.RIGHT * speed * delta
	var t := Time.get_ticks_msec()
	var up := Vector2.UP
	var o := transform.origin
	print(t, up, o, Engine.time_scale)

func _ready():
	var e := Node2D.new()
	add_child(e)
	print(Vector2(1.0, 2.0), self.position, absf(-1.0))
	print(Input.is_action_pressed("jump"), Input.get_axis("left", "right"))
	print(get_tree().get_first_node_in_group("enemy"), randi_range(0, 9), lerpf(0.0, 1.0, 0.5))
