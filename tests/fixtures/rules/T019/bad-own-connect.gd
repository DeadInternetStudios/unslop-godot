#! godot 4.4
extends Node

# `client.connect(...)` calls the class's own method, so V005 stays quiet. Godot 4 does not let a
# class replace Object.connect(), though, and T019 reports the declaration.
class Client:
	func connect(host: String, port: int, name: String) -> void:  #~ T019
		pass

func _ready():
	var client := Client.new()
	client.connect("localhost", 80, "player")
