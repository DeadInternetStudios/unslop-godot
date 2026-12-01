extends Node

var inventory = Inventory.new()
var other_inventory
var target


func _ready() -> void:
	var item = "sword"
	assert(inventory.remove_item(item), "item missing")  #~ T014
	assert(other_inventory.remove_item(item))  #~ T014
	assert(target.consume_ammo() > 0)  #~ T014
