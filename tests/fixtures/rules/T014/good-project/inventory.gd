class_name Inventory
extends RefCounted

var items: Array = []


func add_item(item) -> void:
	items.append(item)


func has_item(item) -> bool:
	return item in items


func count_named(item_name: String) -> int:
	var total := 0
	for item in items:
		if item == item_name:
			total += 1
	return total


func summary() -> Dictionary:
	var out := {}
	for item in items:
		out[item] = out.get(item, 0) + 1
	return out
