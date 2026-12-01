extends Node

var inventory = Inventory.new()
var other_inventory
var target


func _ready() -> void:
	var item = "sword"
	inventory.add_item(item)
	assert(inventory.has_item(item), "item missing")
	assert(other_inventory.has_item(item))
	assert(inventory.count_named("sword") == 1)
	assert(inventory.summary().size() > 0)
	assert(target.get_ammo() > 0)
	assert(target.can_consume_ammo())
