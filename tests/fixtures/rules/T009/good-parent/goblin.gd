extends Creature

var rage = 20
const LIMIT = 6
signal enraged

func hurt(amount: int) -> void:
	health -= amount * 2
	rage += amount
