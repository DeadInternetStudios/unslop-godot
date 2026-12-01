#! godot 4.3
extends Node2D

signal done
const SPEED = 5.0
const TABLE = {"a": 1}
enum Mode { A, B }

var hp: int = 5
var counts: Array[int] = [1, 2]
var label_text := "x"
@onready var label: Label = $Label
@onready var sprite := $Sprite as Sprite2D
@export var health := 100
@export var node_ref: Node2D

func typed(n: int) -> int:
	return n

func _ready():
	var a := hp * 2
	var b := counts[0]
	var s := SPEED * 2.0
	var t := TABLE["a"]
	var m := Mode.A
	var e := Mode["A"]
	var c := typed(3)
	var n := $Foo
	var g := get_node("Foo")
	var l := load("res://icon.png")
	var keys := {"a": 1}.keys()
	var first_child := get_children()[0]
	var first_name := get_children()[0].name
	var r := randi() % 3
	var lf := lerpf(0.0, 1.0, 0.5)
	var nm := $Foo.name
	var cc := $Foo.get_child_count()
	var px := position.x
	var p := node_ref.position
	var txt := label.text
	var st := str(hp) + "x"
	var ln := len(counts)
	var cast := int(hp)
	var tx := label_text.length() + 1
	var al := hp if hp > 2 else 0
	var fm := "hp %d" % 3
	var neg := not (hp > 2)
	var both := hp > 1 and health > 2
	var sz := {"a": 1}.size()
	var made := Node.new().get_child_count()
	var inst_ok := sprite.texture
	print(a, b, s, t, m, e, c, n, g, l, keys, first_child, first_name, r, lf, nm, cc, px, p, txt, st, ln, cast, tx, al, fm, neg, both, sz, made, inst_ok)
	for child in get_children():
		var cn := child.name
		print(cn)
	for i in range(3):
		var dbl := i * 2
		print(dbl)
	for item in counts:
		var dbl2 := item * 2
		print(dbl2)
	for ch in get_tree().get_nodes_in_group("x"):
		var chn := ch.get_child_count()
		print(chn)
