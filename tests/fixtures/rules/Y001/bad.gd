extends CharacterBody2D

func _ready() -> void:
	collision_layer = 3 #~ Y001
	collision_mask = 5 #~ Y001
	$Hitbox.collision_layer = 12 #~ Y001
	$Hitbox.collision_mask = 7 #~ Y001


func spawn(bullet: Area2D) -> void:
	bullet.collision_mask = 6 #~ Y001


func setup_layers() -> void:
	set_collision_layer_value(0, true) #~ Y001
	set_collision_mask_value(33, true) #~ Y001
	set_collision_mask_value(-1, false) #~ Y001
	for i in range(32):
		set_collision_mask_value(i, true) #~ Y001
	for layer in 8:
		$Hitbox.set_collision_layer_value(layer, true) #~ Y001
