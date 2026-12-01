#! godot 4.3
extends CharacterBody2D

func _physics_process(delta):
	var h = Input.GetAxis("Horizontal")  #~ A004
	var v = Input.GetAxisRaw("Vertical")  #~ A004
	if Input.GetKey(KeyCode.Space):  #~ A004
		velocity.y = -300
	if Input.GetButtonDown("Jump"):  #~ A004
		velocity.y = -400
	if Input.GetKeyDown(KeyCode.E):  #~ A004
		pass
	velocity.x = h * 200 + v
	move_and_slide()
