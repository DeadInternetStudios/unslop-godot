#! godot 4.8
extends Node3D

func _notification(what: int) -> void:
	match what:
		NOTIFICATION_ENTER_WORLD:
			_enter_world()
		NOTIFICATION_EXIT_WORLD:
			self._exit_world()

func _enter_world() -> void:
	print("register with world")

func _exit_world() -> void:
	print("detach from world")

class Menu extends Node2D:
	func _enter_world() -> void:
		pass

class CustomQueue extends Node3D:
	static func _enter_world() -> void:
		pass

	func _exit_world(where: World3D) -> void:
		print(where)
