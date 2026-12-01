extends CharacterBody2D

var action_name := "move_left"


func _ready() -> void:
	InputMap.add_action("dash")
	if not InputMap.has_action("shoot"):
		InputMap.add_action("shoot")


func _physics_process(_delta: float) -> void:
	var dir := Input.get_axis("move_left", "move_right")
	if Input.is_action_pressed("dash") or Input.is_action_pressed("shoot"):
		print("go")
	if Input.is_action_pressed("ui_cancel") or Input.is_action_just_pressed("ui_accept"):
		print("menu")
	if Input.is_action_pressed(action_name):
		print("dynamic")
	if Input.is_action_pressed("move_" + "left"):
		print("built")
	velocity.x = dir * 100.0
	move_and_slide()
