extends Node
# unslop-godot probe. This file is copied into a throw-away copy of a project and started as an
# autoload there, so the project itself never changes. It plays the main scene for a fixed
# number of frames, presses scripted actions, and prints where the tracked nodes are at fixed
# moments of game time. unslop-godot reads that output and compares runs made at other frame
# rates and physics tick rates.
#
# Written for GDScript of Godot 4.0 and later, so it runs on the project's own version.
#
# Arguments after `--` on the command line, each as key=value:
#   fps=60            the frame rate of this run (the engine is started with --fixed-fps)
#   frames=180        how many frames to play
#   step_frames=30    frames between two samples (the same game time in every run)
#   track=Player,Cam  node names or classes to follow (empty: every scripted node, body and camera)
#   actions=a:0-2,b:1 action:from-to holds an action, action:at taps it for a tenth of a second
#   label=name        printed back so a run can be told from another

const MARK := "@@UNSLOP_PROBE@@ "
const DONE := "@@UNSLOP_PROBE_DONE@@ "
const KINDS := ["CharacterBody2D", "CharacterBody3D", "RigidBody2D", "RigidBody3D", "Camera2D", "Camera3D"]
const MAX_NODES := 80

var _fps := 60
var _frames_total := 180
var _step_frames := 30
var _track: PackedStringArray = PackedStringArray()
var _label := ""
var _plan: Array = []

var _frames := 0
var _nodes: Array = []
var _known := {}
var _held := {}
var _delta_min := 1.0e9
var _delta_max := 0.0
var _started := false
var _finished := false


func _init() -> void:
	# Whatever the game draws at random, it draws the same numbers in every run.
	seed(0)


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	process_priority = -100000
	var args := {}
	for raw in OS.get_cmdline_user_args():
		var at := String(raw).find("=")
		if at > 0:
			args[String(raw).substr(0, at)] = String(raw).substr(at + 1)
	_fps = maxi(1, int(args.get("fps", "60")))
	_frames_total = maxi(1, int(args.get("frames", "180")))
	_step_frames = maxi(1, int(args.get("step_frames", "30")))
	_label = String(args.get("label", ""))
	_track = String(args.get("track", "")).split(",", false)
	_plan = _parse_plan(String(args.get("actions", "")))


func _parse_plan(text: String) -> Array:
	var plan := []
	for part in text.split(",", false):
		var halves := part.split(":")
		if halves.size() != 2:
			continue
		var when := halves[1].split("-")
		var from := float(when[0])
		var to := float(when[1]) if when.size() > 1 else from + 0.1
		plan.append({"action": halves[0], "from": from, "to": to})
	return plan


func _process(delta: float) -> void:
	if _finished:
		return
	if not _started:
		# The main scene is added after the autoloads: wait until it is there.
		if get_tree().current_scene == null and _frames < 600:
			_frames += 1
			return
		_started = true
		_frames = 0
		_press_due(0.0)
		_sample(0.0)
		return
	_frames += 1
	_delta_min = minf(_delta_min, delta)
	_delta_max = maxf(_delta_max, delta)
	var t := float(_frames) / float(_fps)
	_press_due(t)
	if _frames % _step_frames == 0 or _frames >= _frames_total:
		_sample(t)
	if _frames >= _frames_total:
		_finish()


## Presses an action when its time has come and lets it go when its time is over.
func _press_due(t: float) -> void:
	for item in _plan:
		var action: String = item["action"]
		var want: bool = t >= float(item["from"]) - 1.0e-6 and t < float(item["to"]) - 1.0e-6
		if want and not _held.get(action, false):
			_held[action] = true
			Input.action_press(action)
			_send(action, true)
		elif not want and _held.get(action, false):
			_held[action] = false
			Input.action_release(action)
			_send(action, false)


func _send(action: String, pressed: bool) -> void:
	var event := InputEventAction.new()
	event.action = action
	event.pressed = pressed
	Input.parse_input_event(event)


## Adds the nodes that are worth following and are not followed yet. It runs at every sample, so
## a bullet or an enemy that the game spawns while it plays is picked up too.
func _rescan() -> void:
	var queue := [get_tree().root]
	while not queue.is_empty():
		var node: Node = queue.pop_front()
		for child in node.get_children():
			queue.append(child)
		if node == self or _nodes.size() >= MAX_NODES:
			continue
		var id := node.get_instance_id()
		if _known.has(id):
			continue
		if _wanted(node):
			_known[id] = true
			_nodes.append(node)


func _wanted(node: Node) -> bool:
	if not (node is Node2D or node is Node3D):
		return false
	if _track.is_empty():
		if node.get_script() != null:
			return true
		for kind in KINDS:
			if node.is_class(kind):
				return true
		return false
	for item in _track:
		if String(node.name) == item or node.is_class(item):
			return true
	return false


func _sample(t: float) -> void:
	_rescan()
	var nodes := {}
	for node in _nodes:
		if not is_instance_valid(node) or not node.is_inside_tree():
			continue
		var script = node.get_script()
		var entry := {
			"class": node.get_class(),
			"script": script.resource_path if script != null else "",
		}
		if node is Node2D:
			var p: Vector2 = node.global_position
			entry["p"] = [snappedf(p.x, 0.001), snappedf(p.y, 0.001)]
			entry["r"] = snappedf(node.global_rotation, 0.0001)
		else:
			var p3: Vector3 = node.global_position
			entry["p"] = [snappedf(p3.x, 0.001), snappedf(p3.y, 0.001), snappedf(p3.z, 0.001)]
			var basis: Basis = node.global_transform.basis
			var q := Quaternion.IDENTITY
			if absf(basis.determinant()) > 1.0e-7:
				q = basis.orthonormalized().get_rotation_quaternion()
			entry["r"] = [snappedf(q.x, 0.0001), snappedf(q.y, 0.0001), snappedf(q.z, 0.0001), snappedf(q.w, 0.0001)]
		nodes[str(node.get_path())] = entry
	var line := {"t": snappedf(t, 0.0001), "frame": _frames, "tick": Engine.get_physics_frames(), "nodes": nodes}
	print(MARK + JSON.stringify(line))


func _finish() -> void:
	_finished = true
	for action in _held:
		if _held[action]:
			Input.action_release(action)
	var info := Engine.get_version_info()
	var meta := {
		"label": _label,
		"fps": _fps,
		"ticks": Engine.physics_ticks_per_second,
		"frames": _frames,
		"delta_min": snappedf(_delta_min, 0.000001),
		"delta_max": snappedf(_delta_max, 0.000001),
		"tracked": _nodes.size(),
		"godot": "%s.%s.%s" % [info.get("major", 0), info.get("minor", 0), info.get("patch", 0)],
	}
	print(DONE + JSON.stringify(meta))
	get_tree().quit()
