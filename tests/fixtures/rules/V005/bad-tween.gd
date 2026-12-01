#! godot 4.3
#! engine: runtime
extends Node2D

@onready var tween = $Tween

func _ready():
	tween.interpolate_property(self, "position", Vector2.ZERO, Vector2(100, 0), 1.0)  #~ V005
	tween.start()  #~ V005
