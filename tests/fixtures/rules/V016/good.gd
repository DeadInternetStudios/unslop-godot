#! godot 4.8
class_name ItemFactory
extends RefCounted

func registered() -> bool:
	for entry in ProjectSettings.get_global_class_list():
		if entry["class"] == &"ItemFactory":
			return true
	return false

func can_create() -> bool:
	var script_type: Script = ItemFactory
	return script_type.can_instantiate()

func check_type(type_name: StringName) -> void:
	print(ClassDB.can_instantiate("Node"))
	print(ClassDB.can_instantiate(&"PluginType"))
	print(ClassDB.can_instantiate(type_name))

func can_instantiate(_kind: StringName) -> bool:
	return true

func check_local() -> void:
	print(self.can_instantiate("ItemFactory"))
