## Pixel streaks fly on ballistic paths. Blood hits the paving and leaves a stain.
extends Node2D

const FIRE := [Color("#fffce1"), Color("#ffcf66"), Color("#ff7437")]
const INK := [Color("#ff3033"), Color("#b20f29"), Color("#730e23")]
const ICE := [Color("#edffff"), Color("#94edff"), Color("#6995cf")]

class Drop:
	var at: Vector2
	var speed: Vector2
	var ink: Color
	var blood: bool
	var floor_y: int
	var ticks: int


var drops: Array[Drop] = []
var stains: Array[Vector2i] = []
var origin := Vector2.ZERO
var flash := 0
var finish := 0
var tint := Color.WHITE
var facing := 1
var power := 0.0


func clear() -> void:
	stains.clear()
	drops.clear()
	flash = 0
	finish = 0
	power = 0
	queue_redraw()


func spray(kind: String, x: float, side: int, blood: bool) -> void:
	var wound := kind in ["finish", "wound"]
	var trail := kind == "dash"
	var blade := kind in ["perfect", "parry"]
	var many := wound or kind == "perfect"
	var colors := INK if wound and blood else ICE if trail or blade else FIRE
	var count := 50 if many else 10 if trail else 25
	facing = side
	origin = Vector2(x, 115)
	tint = colors.front()
	power = 5.5 if many else 2.9
	flash = 5 if many else 2
	if wound:
		finish = 13
	if trail:
		flash = 0
	for i in range(count):
		var drop := Drop.new()
		drop.at = origin + Vector2(randf_range(-4, 4), randf_range(-7, 7))
		drop.speed = Vector2(randf_range(0.6, 4.7) * side, randf_range(-4.3, 0.7))
		drop.blood = wound and blood
		drop.ink = colors.pick_random()
		drop.ticks = randi_range(10, 30) if not drop.blood else 55
		drop.floor_y = randi_range(133, 140)
		if trail:
			drop.at.y = randf_range(111, 133)
			drop.speed = Vector2(randf_range(-1.3, 2.0) * side, randf_range(-1, 0))
			drop.ticks = 8
		elif not wound or i % 6 == 1:
			drop.speed = Vector2.from_angle(randf() * TAU) * randf_range(0.4, 3.9)
		if many:
			drop.speed *= 1.25
		drops.push_back(drop)


func advance() -> void:
	flash = maxi(0, flash - 1)
	finish = maxi(0, finish - 1)
	power = maxf(0, power * 0.84 - 0.04)
	for i in range(drops.size() - 1, -1, -1):
		var d := drops[i]
		d.at += d.speed
		d.speed.y += 0.19
		d.speed.x *= 0.95
		d.ticks -= 1
		if d.at.y >= d.floor_y:
			if d.blood:
				stains.push_back(Vector2i(roundi(d.at.x), d.floor_y))
			d.ticks = 0
		if d.ticks <= 0:
			drops.remove_at(i)
	queue_redraw()


func _draw() -> void:
	for at in stains:
		draw_rect(Rect2(at, Vector2(3, 1)), Color("#871127"))
	for d in drops:
		var head := d.at.round()
		draw_line(head, (d.at - d.speed * 1.5).round(), d.ink, 1.0)
		if d.blood and d.ticks % 3 == 0:
			draw_rect(Rect2(head, Vector2(2, 2)), d.ink)
	if flash:
		var at := origin.round()
		var blade := Vector2(facing * flash * 8, -flash * 4)
		draw_line(at - blade, at + blade, tint, 2.0)
		draw_line(at - blade, at, Color.WHITE, 1.0)
		draw_line(at - Vector2(0, flash * 3), at + Vector2(0, flash * 3), Color.WHITE, 1.0)
	if finish:
		# A final edge runs past both swords, then breaks into the spray.
		var ray := Vector2(facing * 12, -3)
		var head := origin + ray * mini(10, (14 - finish) * 2)
		var tail := origin - ray * (finish - 5)
		var edge := tint
		edge.a = minf(1, finish / 6.0)
		draw_line(tail, head, edge, 2.0)
		if finish > 6:
			draw_line(tail + Vector2.UP, head + Vector2.UP, Color("#fff4d8"), 1.0)
