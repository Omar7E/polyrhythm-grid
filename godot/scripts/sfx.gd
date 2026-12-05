extends Node
## Procedural sound: gunshots, punches, crashes, horn, engine loop and city ambience, all synthesised.

const RATE := 22050
var _s := {}
var engine_player: AudioStreamPlayer
var amb: AudioStreamPlayer
var _rng := RandomNumberGenerator.new()

func _ready() -> void:
	_rng.seed = 99
	_s.shot = _make(0.55, func(t, i): return _noise() * exp(-t * 14.0) * 0.9 + sin(TAU * 60.0 * t) * exp(-t * 18.0) * 0.8)
	_s.punch = _make(0.18, func(t, i): return (sin(TAU * 80.0 * t) * 0.8 + _noise() * 0.4) * exp(-t * 30.0))
	_s.crash = _make(0.9, func(t, i): return (_noise() * 0.8 + sin(TAU * 45.0 * t) * 0.5) * exp(-t * 5.0))
	_s.glass = _make(0.5, func(t, i): return (_noise() * 0.6 * exp(-t * 9.0) + sin(TAU * 3200.0 * t + sin(t * 90.0)) * 0.2 * exp(-t * 12.0)))
	_s.horn = _make(0.5, func(t, i): return (signf(sin(TAU * 349.0 * t)) * 0.25 + signf(sin(TAU * 440.0 * t)) * 0.25) * minf(1.0, (0.5 - t) * 20.0))
	_s.click = _make(0.05, func(t, i): return sin(TAU * 1800.0 * t) * exp(-t * 90.0) * 0.5)
	_s.ui = _make(0.09, func(t, i): return sin(TAU * (880.0 + t * 2000.0) * t) * exp(-t * 40.0) * 0.35)
	_s.engine = _make(1.0, func(t, i): return (fposmod(t * 55.0, 1.0) - 0.5) * 0.5 + (fposmod(t * 110.0, 1.0) - 0.5) * 0.25 + _noise() * 0.05, true)
	_s.amb = _make(6.0, func(t, i): return _brown_step(), true)
	engine_player = AudioStreamPlayer.new()
	engine_player.stream = _s.engine
	engine_player.volume_db = -14.0
	add_child(engine_player)
	amb = AudioStreamPlayer.new()
	amb.stream = _s.amb
	amb.volume_db = -20.0
	add_child(amb)

var _brown := 0.0
func _brown_step() -> float:
	_brown = clampf(_brown + _noise() * 0.02, -1.0, 1.0) * 0.998
	return _brown * 0.9

func _noise() -> float:
	return _rng.randf() * 2.0 - 1.0

func _make(length: float, f: Callable, loop := false) -> AudioStreamWAV:
	var n := int(length * RATE)
	var data := PackedByteArray()
	data.resize(n * 2)
	for i in n:
		var v: float = clampf(f.call(float(i) / RATE, i), -1.0, 1.0)
		data.encode_s16(i * 2, int(v * 32000.0))
	var w := AudioStreamWAV.new()
	w.format = AudioStreamWAV.FORMAT_16_BITS
	w.mix_rate = RATE
	w.stereo = false
	w.data = data
	if loop:
		w.loop_mode = AudioStreamWAV.LOOP_FORWARD
		w.loop_end = n
	return w

func start_ambience() -> void:
	amb.play()

func _at(key: String, pos: Vector3, vol := 0.0, pitch := 1.0, max_d := 120.0) -> void:
	var p := AudioStreamPlayer3D.new()
	p.stream = _s[key]
	p.volume_db = vol
	p.pitch_scale = pitch
	p.max_distance = max_d
	p.unit_size = 8.0
	p.attenuation_model = AudioStreamPlayer3D.ATTENUATION_INVERSE_DISTANCE
	get_tree().current_scene.add_child(p)
	p.global_position = pos
	p.play()
	p.finished.connect(p.queue_free)

func shot(pos: Vector3, vol := 1.0, mine := false) -> void:
	_at("shot", pos, 2.0 if mine else 0.0, _rng.randf_range(0.9, 1.1) * (1.0 if mine else 0.92), 300.0)

func punch(pos: Vector3) -> void:
	_at("punch", pos, -2.0, _rng.randf_range(0.85, 1.15))

func crash(pos: Vector3, k: float) -> void:
	_at("crash", pos, linear_to_db(k) + 2.0, _rng.randf_range(0.8, 1.1))

func glass(pos: Vector3) -> void:
	_at("glass", pos, -4.0)

func horn(pos: Vector3) -> void:
	_at("horn", pos, -2.0, 1.0, 160.0)

func click() -> void:
	_at("click", G.player.position + Vector3(0, 1.5, 0), -6.0)

func ui() -> void:
	var p := AudioStreamPlayer.new()
	p.stream = _s.ui
	p.volume_db = -10.0
	add_child(p)
	p.play()
	p.finished.connect(p.queue_free)

func engine_start() -> void:
	engine_player.play()

func engine_stop() -> void:
	engine_player.stop()

func engine(spd: float, throttle: float) -> void:
	engine_player.pitch_scale = 0.55 + spd * 0.045 + absf(throttle) * 0.12
	engine_player.volume_db = -16.0 + absf(throttle) * 4.0
