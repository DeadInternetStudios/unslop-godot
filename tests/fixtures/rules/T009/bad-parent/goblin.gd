extends Creature

var health = 20  #~ T009
const LIMIT = 6  #~ T009
signal died  #~ T009
enum Mood { SLY }  #~ T009

func hurt(amount: int) -> void:
	health -= amount * 2
