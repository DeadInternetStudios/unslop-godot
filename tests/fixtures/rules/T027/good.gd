#! godot 4.3
class_name PlayerStats
extends Resource

@export var health = 10

class Buff:
	var amount = 1

class Debuff:
	var amount = -1
