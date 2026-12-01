#! godot 4.3
extends Control

@onready var list: VBoxContainer = $List


func clear_list() -> void:
	for child in list.get_children():
		list.remove_child(child)  #~ L001


func clear_all() -> void:
	for child in get_children():
		remove_child(child)  #~ L001


func clear_by_index() -> void:
	while get_child_count() > 0:
		remove_child(get_child(0))  #~ L001


func clear_kids() -> void:
	var kids := get_children()
	for kid in kids:
		print("removing ", kid.name)
		remove_child(kid)  #~ L001


func clear_group() -> void:
	for enemy in get_tree().get_nodes_in_group("enemies"):
		enemy.get_parent().remove_child(enemy)  #~ L001


func drop_last() -> void:
	var last := get_child(get_child_count() - 1)
	remove_child(last)  # gone from the screen  #~ L001
