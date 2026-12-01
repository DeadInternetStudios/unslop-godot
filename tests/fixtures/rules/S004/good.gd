#! godot 4.3
extends Node

signal health_changed(value)

var health = 100:
	set(v):
		health = v
		health_changed.emit(v)
var last_seen = 0
var position_x = 0.0
var loaded = false
var current_anim = ""
var initial_push = Vector2.ZERO
var pushed = Vector2.ZERO

func hurt(amount):
	health -= amount

func _process(delta):
	position_x += 10.0 * delta
	if health != last_seen:
		print("not stored here")
	if health > 50:
		print("fine")
	# A value worked out this frame and remembered so a call is not repeated: nothing to subscribe to.
	var new_anim = "run" if position_x > 5.0 else "idle"
	if new_anim != current_anim:
		current_anim = new_anim
		print(new_anim)
	# A value that is set once and cleared.
	if initial_push != Vector2.ZERO:
		pushed = initial_push
		initial_push = Vector2.ZERO

func on_changed():
	if health != last_seen:
		last_seen = health

func wait_until_loaded():
	while not loaded:
		print("working")
		await get_tree().process_frame
	await health_changed
