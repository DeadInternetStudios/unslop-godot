extends Node

var count := 0


func take() -> Node:
	count += 1
	var bullet := Node.new()
	bullet.name = "Bullet%d" % count
	add_child(bullet)
	return bullet
