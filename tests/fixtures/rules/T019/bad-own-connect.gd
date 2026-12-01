#! godot 4.3
extends Node

# A project's own `connect` method is not Object.connect().
class Client:
	func connect(host: String, port: int, name: String) -> void:
		pass

func _ready():
	var client := Client.new()
	client.connect("localhost", 80, "player")
