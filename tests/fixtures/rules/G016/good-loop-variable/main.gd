extends Node


func ring_all() -> void:
	for p in [$A, $B]:
		p.play()
