extends CharacterBody2D

@export var stats: EnemyStats


func take_damage(amount: int) -> void:
	stats.health -= amount #~ K001
	if stats.health <= 0:
		queue_free()
