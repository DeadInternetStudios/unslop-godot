extends CharacterBody2D

const ALL := 0b1111
var mask_bits := 1 << 4


func _ready() -> void:
	collision_layer = 1
	collision_mask = 4
	collision_layer = 0b101
	collision_mask = 0x3
	collision_mask = 1 | 2
	collision_mask = 255
	collision_layer = 1 << 2
	collision_mask = 100
	collision_mask = mask_bits
	$Hitbox.collision_layer = 8
	$Hitbox.collision_mask = ALL


func setup_layers() -> void:
	collision_layer = 0
	set_collision_layer_value(3, true)
	set_collision_mask_value(1, true)
	set_collision_mask_value(32, true)
	for i in range(1, 33):
		set_collision_mask_value(i, true)
	for i in range(32):
		set_collision_layer_value(i + 1, true)
	for i in 8:
		print(i)
		set_collision_layer_value(1 + i, true)
