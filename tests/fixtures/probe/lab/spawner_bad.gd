extends Node2D

var frames := 0
var made := 0

func _process(_delta: float) -> void:
	frames += 1
	if frames % 30 == 0:
		made += 1
		var bullet := Node2D.new()
		bullet.name = "Bullet%d" % made
		bullet.set_script(load("res://bullet.gd"))
		add_child(bullet)
