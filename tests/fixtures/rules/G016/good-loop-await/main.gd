extends Node


func burst() -> void:
	for i in 3:
		$Shot.play()
		await get_tree().create_timer(0.4).timeout
