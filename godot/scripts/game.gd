extends Node
## Global game state and shared helpers (autoload "G").

signal noise(pos: Vector3, radius: float, kind: String)

var world
var player
var hud
var mission
var sfx
var traffic
var crowd
var fx
var people: Array = []
var cars: Array = []
var rng := RandomNumberGenerator.new()
var money := 0
var started := false
var time := 0.0
var _voices: Array = []

func _ready() -> void:
	rng.seed = 4242
	_input_map()

func _bind(action: String, keys: Array, mouse := -1) -> void:
	if not InputMap.has_action(action):
		InputMap.add_action(action)
	for k in keys:
		var e := InputEventKey.new()
		e.physical_keycode = k
		InputMap.action_add_event(action, e)
	if mouse >= 0:
		var m := InputEventMouseButton.new()
		m.button_index = mouse
		InputMap.action_add_event(action, m)

func _input_map() -> void:
	_bind("move_f", [KEY_W, KEY_UP])
	_bind("move_b", [KEY_S, KEY_DOWN])
	_bind("move_l", [KEY_A, KEY_LEFT])
	_bind("move_r", [KEY_D, KEY_RIGHT])
	_bind("sprint", [KEY_SHIFT])
	_bind("crouch", [KEY_C, KEY_CTRL])
	_bind("jump", [KEY_SPACE])
	_bind("interact", [KEY_E])
	_bind("subdue", [KEY_Q])
	_bind("disguise", [KEY_F])
	_bind("aim", [], MOUSE_BUTTON_RIGHT)
	_bind("shoot", [], MOUSE_BUTTON_LEFT)
	_bind("reload", [KEY_R])
	_bind("map", [KEY_M])
	_bind("pause", [KEY_P, KEY_ESCAPE])
	_bind("horn", [KEY_H])
	_bind("skip", [KEY_ENTER])
	_bind("voices", [KEY_N])
	for i in 4:
		_bind("choice%d" % (i + 1), [KEY_1 + i])

func _process(dt: float) -> void:
	if started:
		time += dt

func make_noise(pos: Vector3, radius: float, kind: String) -> void:
	noise.emit(pos, radius, kind)

# ------------------------------------------------------------- speech

var voices_on := true

func speak(who: String, text: String, pitch := 1.0) -> void:
	if not voices_on:
		return
	if _voices.is_empty():
		# browsers load their voice list late, so ask again every few seconds rather than once
		if time - _tts_check < 4.0 and _tts_check > -1.0:
			return
		_tts_check = time
		var all := DisplayServer.tts_get_voices()
		for v in all:
			if String(v.get("language", "")).begins_with("en"):
				_voices.append(v.id)
		if _voices.is_empty():
			for v in all:
				_voices.append(v.id)
	if _voices.is_empty():
		return
	var vid: String = _voices[abs(who.hash()) % _voices.size()]
	DisplayServer.tts_stop()
	DisplayServer.tts_speak(text, vid, 70, pitch, 1.0)

var _tts_check := -10.0

func stop_speech() -> void:
	if not _voices.is_empty():
		DisplayServer.tts_stop()
