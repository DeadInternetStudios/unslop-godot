class_name Inventory
extends RefCounted

var items: Array = []


func add_item(item) -> void:
	items.append(item)


func remove_item(item) -> bool:
	if item in items:
		items.erase(item)
		return true
	return false
