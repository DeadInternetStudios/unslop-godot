extends Node

func write_replay(wave: int) -> void:
	var path := OS.get_executable_path().get_base_dir() + "/replay.log"  #~ X013
	var file := FileAccess.open(path, FileAccess.WRITE)
	if file == null:
		return
	file.store_line("wave %d" % wave)
