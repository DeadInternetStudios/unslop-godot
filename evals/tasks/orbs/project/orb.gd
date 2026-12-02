extends Area2D

export var value = 1
var base_y := 0.0


func _ready():
	add_to_group("orb")
	base_y = position.y
	yield(get_tree().create_timer(6.0), "timeout")
	queue_free()


func _process(delta):
	position.y += sin(Time.get_ticks_msec() / 400.0) * 20.0 * delta
