#! godot 4.8
#! engine: runtime
class_name InventoryItem
extends RefCounted

const TYPE_NAME := &"InventoryItem"

func can_create() -> bool:
	return ClassDB.can_instantiate("InventoryItem")  #~ V016

func check_names() -> void:
	const LOCAL_NAME := "InventoryItem"
	print(ClassDB.can_instantiate(&"InventoryItem"))  #~ V016
	print(ClassDB.can_instantiate(TYPE_NAME))  #~ V016
	print(ClassDB.can_instantiate(LOCAL_NAME))  #~ V016
