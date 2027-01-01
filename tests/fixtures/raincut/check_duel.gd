# Run as the main loop in a private copy with command-line Godot.
extends SceneTree

const Combat = preload("res://combat.gd")
var failures := 0


func expect(condition: bool, note: String) -> void:
	if not condition:
		push_error(note)
		failures += 1


func advance_until(game: Combat, reached: Callable, limit := 240) -> bool:
	for _frame in range(limit):
		if reached.call():
			return true
		game.tick()
	return reached.call()


func ready_to_strike(game: Combat, attack: int, ticks_before := 2) -> void:
	expect(advance_until(game, func() -> bool:
		return game.pattern_index == attack and game.foe.pose == "ready" and game.windup - game.foe.age == ticks_before
	), "%s did not ready attack %d" % [game.rival.name, attack])


func effects(game: Combat) -> Array[String]:
	var trace: Array[String] = []
	game.effect.connect(func(kind: String, _x: float, _direction: int) -> void: trace.append(kind))
	return trace


func expect_finished_round(game: Combat, trace: Array[String], hero_won: bool) -> void:
	var lethal_effect := "finish" if hero_won else "wound"
	expect(game.ended and game.hero.alive == hero_won and game.foe.alive != hero_won and game.opening == 0,
			"One clean hit must end the duel")
	expect(trace.count(lethal_effect) == 1, "A lethal cut must emit exactly one %s" % lethal_effect)
	var effect_count := trace.size()
	var points := game.score
	for frame in range(90):
		game.press(["cut", "guard", "dash"][frame % 3])
		game.tick(1)
	expect(game.ended and game.hero.alive == hero_won and game.foe.alive != hero_won,
			"Inputs during the fall changed the winner")
	expect(game.score == points and trace.size() == effect_count, "A finished duel still accepted new attacks")


func check_mistimed_actions() -> void:
	var miss := Combat.new()
	var whiff := effects(miss)
	miss.press("cut")
	for _frame in range(Combat.END + 1):
		miss.tick()
	expect(whiff == ["swing"] and miss.foe.alive and miss.hero.alive and miss.score == 0,
			"A cut out of range should pass through empty air once")
	var early := Combat.new()
	var early_effects := effects(early)
	ready_to_strike(early, 1, 25)
	early.press("guard")
	expect(advance_until(early, func() -> bool: return early.ended), "A guard pressed too early saved the hero")
	expect(early.parries == 0, "An early guard counted as a parry")
	expect_finished_round(early, early_effects, false)
	var sweep := Combat.new(1)
	ready_to_strike(sweep, 1)
	expect(sweep.intent == "sweep", "The Pale Fox should open with a sweep")
	sweep.press("guard")
	expect(advance_until(sweep, func() -> bool:
		return sweep.foe.pose == "cut" and sweep.foe.age == Combat.FIRST - 1
	), "The sweep did not reach its last windup tick")
	expect(sweep.hero.alive and sweep.hero.pose == "guard", "The hero should be guarding before the sweep hits")
	sweep.tick()
	expect(sweep.ended and not sweep.hero.alive and sweep.foe.alive and sweep.parries == 0,
			"A sweep must kill a guarding hero on contact")
	var block := Combat.new()
	var block_effects := effects(block)
	ready_to_strike(block, 1, 36)
	block.press("cut")
	for _frame in range(Combat.END):
		block.tick()
	expect(block_effects.count("swing") == 1 and block_effects.count("block") == 1,
			"A premature cut must meet the blade exactly once")
	expect(block.foe.alive and not block.ended and block.score == 0, "A raw cut bypassed a ready rival's guard")


func check_full_exchanges() -> void:
	var fox := Combat.new(1)
	ready_to_strike(fox, 1)
	fox.press("dash")
	expect(advance_until(fox, func() -> bool: return fox.dodges == 1), "The sweep could not be dodged")
	expect(fox.opening == 0 and fox.hero.alive, "Dodging the Fox's first strike should lead to a follow-up")
	ready_to_strike(fox, 2)
	expect(fox.intent == "slash", "The Fox's second strike must be a slash")
	fox.press("guard")
	expect(advance_until(fox, func() -> bool: return fox.opening > 0) and fox.parries == 1,
			"The Fox should open after the follow-up is parried")
	expect(advance_until(fox, func() -> bool:
		return fox.foe.pose == "ready" and fox.opening == 0 and fox.pattern_index == 1
	) and fox.foe.alive and not fox.ended, "The Fox did not recover after the counter window closed")
	var oni := Combat.new(2)
	var sequence := ["slash", "slash", "sweep", "slash"]
	for index in range(sequence.size()):
		ready_to_strike(oni, index + 1)
		expect(oni.intent == sequence[index], "Unexpected Oni King attack in slot %d" % (index + 1))
		oni.press("dash" if sequence[index] == "sweep" else "guard")
		expect(advance_until(oni, func() -> bool: return oni.parries + oni.dodges == index + 1),
				"Failed to defend the Oni King's attack %d" % (index + 1))
		expect((oni.opening > 0) == (index == sequence.size() - 1) and not oni.perfect,
				"Ordinary defense must create a counter window only on the last attack")
	oni.press("cut")
	expect(advance_until(oni, func() -> bool: return oni.ended) and oni.hero.alive and not oni.foe.alive,
			"One ordinary counter should defeat the Oni King")


func check_lethal_cuts() -> void:
	var counter := Combat.new(2)
	var trace := effects(counter)
	expect(advance_until(counter, func() -> bool:
		return counter.foe.pose == "cut" and counter.foe.age == Combat.FIRST - 2
	), "The first slash did not reach the perfect parry window")
	counter.press("guard")
	expect(advance_until(counter, func() -> bool: return counter.opening > 0), "A perfect parry did not break the chain")
	expect(counter.perfect and counter.parries == 1 and counter.pattern_index == 1,
			"A perfect parry must open the Oni King on his first slash")
	counter.press("cut")
	expect(advance_until(counter, func() -> bool: return counter.ended) and counter.freeze > 0 and counter.score > 0,
			"The killing stroke did not score or apply hit stop")
	var hero_x := counter.hero.x
	var foe_x := counter.foe.x
	var hero_age := counter.hero.age
	var foe_age := counter.foe.age
	for _frame in range(counter.freeze):
		counter.tick()
	expect(counter.hero.x == hero_x and counter.foe.x == foe_x and counter.hero.age == hero_age and counter.foe.age == foe_age,
			"Hit stop should freeze both fighters at contact")
	counter.tick()
	expect(counter.foe.x > foe_x, "The fallen rival should slide after hit stop ends")
	expect_finished_round(counter, trace, true)
	var dash := Combat.new()
	ready_to_strike(dash, 1)
	dash.press("dash")
	dash.tick()
	expect(dash.hero.pose == "dash", "The counter must be buffered during the dash")
	dash.press("cut")
	expect(advance_until(dash, func() -> bool: return dash.opening > 0) and dash.dodges == 1,
			"Dodging the final slash in range should create an opening")
	expect(advance_until(dash, func() -> bool: return dash.ended) and dash.hero.alive and not dash.foe.alive,
			"The buffered counter did not kill the Ash Guard")
	expect(dash.hero.x > dash.foe.x and dash.hero.face < 0, "A buffered counter must turn around after crossing the rival")
	var back := Combat.new()
	ready_to_strike(back, 1, 27)
	back.press("dash")
	back.tick()
	expect(advance_until(back, func() -> bool: return back.hero.pose == "idle"), "The dash did not recover")
	expect(back.foe.pose == "ready" and back.opening == 0 and (back.hero.x - back.foe.x) * back.foe.face < 0,
			"An early dash should reach the Ash Guard's back during his windup")
	back.press("cut")
	expect(advance_until(back, func() -> bool: return back.ended) and back.hero.alive and not back.foe.alive,
			"A clean cut to the back must kill the Ash Guard without a parry")


func take_turn(game: Combat) -> void:
	var axis := 0
	if not game.freeze:
		if game.foe.pose == "ready" and game.foe.age == game.windup - 2:
			game.press("dash" if game.intent == "sweep" else "guard")
		elif game.opening > 0 and game.hero.pose in ["idle", "run"]:
			var distance := game.foe.x - game.hero.x
			if absf(distance) > Combat.REACH:
				axis = 1 if distance > 0.0 else -1
			else:
				game.press("cut")
	game.tick(axis)


func _initialize() -> void:
	check_mistimed_actions()
	check_full_exchanges()
	check_lethal_cuts()
	seed(4915)
	for wave in range(1, 16):
		var run := Combat.new((wave - 1) % Combat.RIVALS.size(), wave)
		for _frame in range(1800):
			take_turn(run)
			expect(run.hero.x >= Combat.LEFT and run.hero.x <= Combat.RIGHT, "Hero left the lane")
			if run.ended:
				break
		expect(run.ended and run.hero.alive and not run.foe.alive and run.score > 0, "Survival wave %d was not beatable" % wave)
	print("Raincut combat checks finished with ", failures, " failures")
	quit(1 if failures else 0)
