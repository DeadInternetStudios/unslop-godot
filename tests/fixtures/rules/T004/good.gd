#! godot 4.3
extends Node2D

@export var speed = 5
@export_range(0, 10) var jump_height := 3
@export_group("Parts")
@export var sprite: Sprite2D
@onready var label: Label = $Label
@onready
var other: Node = $Other

func _ready():
	label.text = str(speed)
