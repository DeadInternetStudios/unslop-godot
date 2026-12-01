#! godot 4.3
extends CharacterBody2D

# These all load: a variable may have the name of an engine method, a function may have the name
# of an engine property, and locals and parameters may shadow anything.
var hide = false
var show = true
var rotate = false
var translate = Vector2.ZERO
var speed = 200.0
var jump_speed = -400.0
var coins := 0
var meta = null  # Object has get_meta() and set_meta(), and no property called meta

func position_text() -> String:
	return str(global_position)

func visible_names():
	var name = "local"
	var position = 3
	return [name, position]

func place(position: Vector2, visible: bool) -> void:
	global_position = position
	self.visible = visible

func _physics_process(delta):
	velocity.x = speed
	move_and_slide()
