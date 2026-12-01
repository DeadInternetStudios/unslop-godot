#! godot 4.3
extends Node

signal done

# Nothing here is a typo: the project has a `health` and a `take_damage` somewhere.
class Enemy:
	var health = 10

	func take_damage(amount):
		health -= amount

func _ready():
	# A loop over get_children() or a group hands out Nodes, so anything a Node lacks is a Variant.
	for child in get_children():
		var hp := child.health  #~ T001
		var hooked := child.done.connect(_ready)  #~ T001
		var count := child.get_child_count()
		print(hp, hooked, count)
	for member in get_tree().get_nodes_in_group("enemies"):
		var left := member.take_damage(1)  #~ T001
		var label := member.name
		print(left, label)
	for kid in $Holder.get_children():
		var alive := kid.health > 0  #~ T001
		var stats := kid.health  #~ T001
		print(alive, stats)
