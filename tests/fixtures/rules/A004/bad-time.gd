#! godot 4.3
extends Node2D

var elapsed := 0.0

func _process(delta):
	elapsed = Time.time  #~ A004
	Time.timeScale = 0.5  #~ A004
	position.x += 10.0 * Time.deltaTime  #~ A004
	if elapsed > 10.0:
		Application.Quit()  #~ A004

func _physics_process(delta):
	var step = Time.fixedDeltaTime  #~ A004
	print(step)

func helper():
	return Time.deltaTime  #~ A004
