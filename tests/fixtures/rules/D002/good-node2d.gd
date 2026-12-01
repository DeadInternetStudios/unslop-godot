#! godot 4.3
extends Node2D

# No CharacterBody2D here: the script moves itself, so delta belongs in the sum.
var velocity := Vector2.ZERO

func _physics_process(delta):
	position += velocity * delta
