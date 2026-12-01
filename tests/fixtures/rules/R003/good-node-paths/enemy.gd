extends Node2D

@onready var body: Sprite2D = $Body
@onready var weapon: Node = $Weapon


func _ready() -> void:
	print(body, weapon)
