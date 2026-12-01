#! godot 4.3
extends Control

@onready var list: VBoxContainer = $List
var pool: Array[Node] = []
var hidden_page: Node


func clear_list() -> void:
	for child in list.get_children():
		child.queue_free()


func clear_and_free() -> void:
	for child in get_children():
		remove_child(child)
		child.queue_free()


func clear_with_free() -> void:
	for child in get_children():
		list.remove_child(child)
		child.free()


func move_children(to: Node) -> void:
	for child in get_children():
		remove_child(child)
		to.add_child(child)


func recycle(node: Node) -> void:
	remove_child(node)
	pool.append(node)


func hide_page(page: Node) -> void:
	remove_child(page)
	hidden_page = page


func swap(old_node: Node, new_node: Node) -> void:
	remove_child(old_node)
	add_child(new_node)


func detach_first() -> Node:
	var first := get_child(0)
	remove_child(first)
	return first


func keep_first() -> void:
	var first := get_child(0)
	remove_child(first)
	pool.push_back(first)


func park_page(page_name: String) -> void:
	var page := get_node(page_name)
	remove_child(page)
	hidden_page = page


func free_later() -> void:
	for child in get_children():
		remove_child(child)
		child.call_deferred("free")


func reparent_all(to: Node) -> void:
	for child in get_children():
		child.reparent(to)
