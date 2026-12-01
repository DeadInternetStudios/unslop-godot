extends Node

func _ready():
	add_child(Marker.new())
	var other = Marker.new()
	add_child(other)
