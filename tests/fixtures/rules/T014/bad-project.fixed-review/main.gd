extends Node

var inventory = Inventory.new()
var other_inventory
var target


func _ready() -> void:
	var item = "sword"
	var result = inventory.remove_item(item)
	assert(result, "item missing")
	var result2 = other_inventory.remove_item(item)
	assert(result2)
	var result3 = target.consume_ammo()
	assert(result3 > 0)
