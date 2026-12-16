# V014. Run with tools/run-probe.mjs on 4.7.2 and 4.8.
extends SceneTree

class Observer extends Node3D:
	var callbacks := []
	var notifications := []

	func _enter_world() -> void:
		callbacks.append("enter")

	func _exit_world() -> void:
		callbacks.append("exit")

	func _notification(what: int) -> void:
		match what:
			NOTIFICATION_ENTER_WORLD:
				notifications.append("enter")
			NOTIFICATION_EXIT_WORLD:
				notifications.append("exit")

class Base extends Node3D:
	var calls := 0

	func _enter_world() -> void:
		pass

	func _notification(what: int) -> void:
		if what == NOTIFICATION_ENTER_WORLD:
			_enter_world()

class Derived extends Base:
	func _enter_world() -> void:
		calls += 1

class Duplicated extends Derived:
	func _notification(what: int) -> void:
		if what == NOTIFICATION_ENTER_WORLD:
			_enter_world()

func _initialize() -> void:
	await process_frame
	var observer := Observer.new()
	root.add_child(observer)
	root.remove_child(observer)
	print("callbacks=", observer.callbacks, " notifications=", observer.notifications)
	observer.free()
	var child := Derived.new()
	var redundant := Duplicated.new()
	root.add_child(child)
	root.add_child(redundant)
	print("base forwards=", child.calls, " both forward=", redundant.calls)
	child.free()
	redundant.free()
	quit()
