## Raincut's rules run at 60 ticks per second. A single clean contact ends the duel.
extends RefCounted

signal effect(kind: String, x: float, direction: int)

const RIVALS = preload("res://rivals.gd").LIST
const PARRY_TICKS := 18
const PERFECT_TICKS := 3
const DASH_TICKS := 15
const GUARD_COOLDOWN := 31
const DASH_COOLDOWN := 38
const REACH := 45
const LEFT := 20.0
const RIGHT := 300.0
# The first 65 ms cel is the draw. There is only one cutting edge, on tick 4.
const FIRST := 4
const END := 35
const HIT_STOP := 14
const OPEN_TICKS := 48

class Fighter:
	var x: float
	var face: int
	var alive := true
	var pose := "idle"
	var age := 0
	var knockback := 0.0

	func _init(at: float, direction: int) -> void:
		x = at
		face = direction

	func change(next: String) -> void:
		pose = next
		age = 0

	func move(amount: float) -> void:
		x = clampf(x + amount, LEFT, RIGHT)

	func slide() -> void:
		if absf(knockback) <= 0.1:
			return
		var amount := knockback * 0.25
		move(amount)
		knockback -= amount

	func reaches(other: Fighter) -> bool:
		var distance := (other.x - x) * face
		return distance >= -3.0 and distance <= REACH


var hero := Fighter.new(91.0, 1)
var foe := Fighter.new(229.0, -1)
var duel := 0
var wave := 0
var rival: Dictionary
var pattern_index := 0
var intent := ""
var windup := 0
var opening := 0
var freeze := 0
var deflect := 0
var dash_cooldown := 0
var guard_cooldown := 0
var buffered := ""
var buffer_ticks := 0
var dash_direction := 1
var counter := false
var perfect := false
var score := 0
var parries := 0
var dodges := 0
var death_hint := ""
var ended: bool:
	get:
		return not hero.alive or not foe.alive


func _init(index := 0, survival_wave := 0) -> void:
	duel = index
	rival = RIVALS[index]
	wave = survival_wave
	if wave > 0:
		rival = rival.duplicate(true)
		var sequence := ["slash", "sweep", "slash", "slash", "sweep"]
		sequence.shuffle()
		rival.pattern = sequence.slice(0, mini(5, 1 + floori(wave / 2.0)))
		rival.windup = maxi(22, 40 - wave * 2)
		rival.speed = minf(2.2, 1.2 + wave * 0.1)


func press(action: String) -> void:
	if not ended and action in ["cut", "guard", "dash"]:
		buffered = action
		buffer_ticks = DASH_TICKS if hero.pose == "dash" and action == "cut" else 8


func _face() -> int:
	return 1 if hero.x <= foe.x else -1


func _input_move(axis: int) -> void:
	var free := hero.pose in ["idle", "run"]
	if buffer_ticks > 0:
		buffer_ticks -= 1
		if buffered == "guard" and free and guard_cooldown == 0:
			hero.face = _face()
			hero.change("guard")
			guard_cooldown = GUARD_COOLDOWN
			buffer_ticks = 0
			return
		if buffered == "dash" and free and dash_cooldown == 0:
			dash_direction = axis if axis else _face()
			hero.face = dash_direction
			hero.change("dash")
			dash_cooldown = DASH_COOLDOWN
			buffer_ticks = 0
			effect.emit("dash", hero.x, hero.face)
			return
		if buffered == "cut" and (free or (hero.pose == "dash" and hero.age >= 11 and opening > 0)):
			hero.face = _face()
			hero.change("cut")
			# Starting the draw on the last blue tick still guarantees the opening.
			counter = opening > 0
			buffer_ticks = 0
			return
	if free:
		hero.face = _face()
		if axis != 0:
			hero.move(axis * 1.85)
		var walk := "run" if axis else "idle"
		if hero.pose != walk:
			hero.change(walk)


func _prepare() -> void:
	foe.face = -_face()
	intent = rival.pattern[pattern_index]
	pattern_index += 1
	windup = int(rival.windup) + (6 if intent == "sweep" else 0)
	foe.change("ready")


func _enemy_move() -> void:
	if opening > 0:
		return
	if foe.pose == "cut":
		if foe.age < FIRST:
			foe.move(foe.face * 4.0)
		if foe.age == FIRST:
			_strike()
		return
	if foe.pose == "ready":
		# A rival can turn during the start of the windup, then commits.
		if foe.age <= 12:
			foe.face = -_face()
		if foe.age >= windup:
			foe.change("cut")
		return
	foe.face = -_face()
	if absf(foe.x - hero.x) > 48:
		if foe.pose != "run":
			foe.change("run")
		foe.move(foe.face * float(rival.speed))
		return
	_prepare()


func _defended() -> void:
	if perfect or pattern_index == rival.pattern.size():
		# A perfect parry breaks the rest of the sequence in one clash.
		foe.change("hurt")
		opening = OPEN_TICKS
		intent = ""
	else:
		foe.change("idle")
		if absf(foe.x - hero.x) <= 48:
			_prepare()


func _strike() -> void:
	effect.emit("swing", foe.x, foe.face)
	if hero.pose == "dash" or not foe.reaches(hero):
		effect.emit("evade", foe.x, foe.face)
		if absf(hero.x - foe.x) < 70:
			dodges += 1
			dash_cooldown = 0
			_defended()
		else:
			# A distant miss leaves no opportunity to counter from across the lane.
			foe.change("idle")
			intent = ""
			pattern_index = 0
		return
	if hero.pose == "guard" and hero.age < PARRY_TICKS and intent != "sweep":
		perfect = hero.age < PERFECT_TICKS
		parries += 1
		hero.change("idle")
		freeze = 7
		guard_cooldown = 0
		effect.emit("perfect" if perfect else "parry", (hero.x + foe.x) / 2.0, hero.face)
		_defended()
		return
	death_hint = "Dash through red" if intent == "sweep" else "Parry on gold"
	if hero.pose == "cut":
		death_hint = "Wait for blue to cut"
	_finish(hero, foe)


func _slash() -> void:
	effect.emit("swing", hero.x, hero.face)
	if not hero.reaches(foe):
		return
	var behind := (hero.x - foe.x) * foe.face < 0
	if not counter and not behind:
		# The blades meet in front of the rival. There is no body contact.
		freeze = 4
		deflect = 6
		hero.knockback = -hero.face * 5.0
		effect.emit("block", (hero.x + foe.x) / 2.0, hero.face)
		return
	score = 500 + 100 * rival.pattern.size() + (300 if perfect else 0)
	if opening >= OPEN_TICKS - 18:
		score += 100
	_finish(foe, hero)


func _finish(victim: Fighter, attacker: Fighter) -> void:
	victim.alive = false
	victim.change("fall")
	victim.knockback = attacker.face * 32.0
	freeze = HIT_STOP
	opening = 0
	buffer_ticks = 0
	deflect = 0
	effect.emit("finish" if victim == foe else "wound", victim.x, attacker.face)


func _separate() -> void:
	const GAP := 29.0
	var space := GAP - absf(foe.x - hero.x)
	if space <= 0 or hero.pose == "dash":
		return
	var direction := _face()
	foe.move(direction * space / 2)
	hero.move(-direction * (GAP - absf(foe.x - hero.x)))
	foe.move(direction * (GAP - absf(foe.x - hero.x)))


func tick(axis := 0) -> void:
	if freeze > 0:
		freeze -= 1
		return
	hero.slide()
	foe.slide()
	hero.age += 1
	foe.age += 1
	if ended:
		return
	dash_cooldown = maxi(0, dash_cooldown - 1)
	guard_cooldown = maxi(0, guard_cooldown - 1)
	deflect = maxi(0, deflect - 1)
	if (hero.pose == "cut" and hero.age >= END) or (hero.pose == "guard" and hero.age >= PARRY_TICKS) \
			or (hero.pose == "dash" and hero.age >= DASH_TICKS):
		hero.change("idle")
	_input_move(axis)
	if hero.pose == "dash":
		hero.move(dash_direction * (6.0 if hero.age < 9 else 3.0))
	elif hero.pose == "cut":
		if hero.age < FIRST:
			hero.move(hero.face * 5.0)
		if hero.age == FIRST:
			_slash()
	if ended:
		return
	if opening > 0 and not (counter and hero.pose == "cut" and hero.age < FIRST):
		opening -= 1
		if opening == 0:
			perfect = false
			pattern_index = 0
			foe.change("idle")
	_enemy_move()
	if not ended:
		_separate()
