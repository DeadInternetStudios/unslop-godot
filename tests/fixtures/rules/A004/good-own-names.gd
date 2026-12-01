#! godot 4.3
extends Node

var Debug := {"on": true}
var transform := Vector2.ZERO

func Update():
	pass

func Destroy(thing):
	thing.queue_free()

func _process(delta):
	Update()
	Destroy(self)
	print(Debug.on, transform.x)
