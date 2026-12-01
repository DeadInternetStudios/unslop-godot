extends Node

func _ready():
	var scratch = Session.new()
	print(scratch)
	var live = Session.new()
	add_child(live)
