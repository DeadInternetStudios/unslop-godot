extends Node2D

signal fired

const Bullet = preload("res://bullet.tscn")

@export var cooldown := 0.6
var targets: Array[Node2D] = []
var can_fire := true


func _process(delta):
	targets = get_tree().get_nodes_in_group("enemies")
	if targets.is_empty():
		return
	var nearest = targets[0]
	for t in targets:
		if t.global_position.distance_to(global_position) < nearest.global_position.distance_to(global_position):
			nearest = t
	rotate_towards(nearest.global_position)
	if can_fire:
		fire(nearest)


func fire(target):
	can_fire = false
	var bullet = Bullet.instantiate()
	bullet.global_position = $Muzzle.global_position
	bullet.direction = (target.global_position - global_position).normalized()
	bullet.set_speed(320.0)
	bullet.damage = 2
	get_parent().add_child(bullet)
	fired.emit()
	await get_tree().create_timer(cooldown).timeout
	can_fire = true
