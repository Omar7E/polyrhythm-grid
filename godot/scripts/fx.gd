extends Node3D
## Short-lived visual effects: muzzle flashes, tracers, sparks, blood.

var _flash_mat: StandardMaterial3D
var _tracer_mat: StandardMaterial3D
var _blood_mat: StandardMaterial3D
var _spark_mat: StandardMaterial3D

func _ready() -> void:
	_flash_mat = A.color_mat(Color(1.0, 0.75, 0.35), 0.5, 6.0)
	_tracer_mat = A.color_mat(Color(1.0, 0.85, 0.55), 0.5, 3.0)
	_blood_mat = A.color_mat(Color(0.35, 0.02, 0.02), 0.6)
	_spark_mat = A.color_mat(Color(1.0, 0.8, 0.4), 0.5, 4.0)

func _temp(n: Node3D, life: float) -> void:
	add_child(n)
	get_tree().create_timer(life).timeout.connect(n.queue_free)

func muzzle(p: Vector3) -> void:
	var l := OmniLight3D.new()
	l.light_color = Color(1.0, 0.7, 0.35)
	l.light_energy = 3.0
	l.omni_range = 5.0
	l.position = p
	_temp(l, 0.06)
	var s := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = 0.08
	sm.height = 0.16
	s.mesh = sm
	s.material_override = _flash_mat
	s.position = p
	_temp(s, 0.05)

func tracer(a: Vector3, b: Vector3) -> void:
	var ln := a.distance_to(b)
	if ln < 0.5:
		return
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(0.015, 0.015, ln)
	mi.mesh = bm
	mi.material_override = _tracer_mat
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_temp(mi, 0.04)
	mi.look_at_from_position((a + b) / 2.0, b, Vector3.UP if absf((b - a).normalized().y) < 0.99 else Vector3.RIGHT)

func spark(p: Vector3, n: Vector3) -> void:
	for i in 5:
		var s := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(0.03, 0.03, 0.03)
		s.mesh = bm
		s.material_override = _spark_mat
		s.position = p + n * 0.05
		_temp(s, 0.25)
		var tw := create_tween()
		tw.tween_property(s, "position", p + (n + Vector3(randf_range(-0.6, 0.6), randf_range(0, 0.8), randf_range(-0.6, 0.6))) * 0.5, 0.25)

func blood(p: Vector3) -> void:
	for i in 6:
		var s := MeshInstance3D.new()
		var bm := SphereMesh.new()
		bm.radius = 0.04
		bm.height = 0.08
		s.mesh = bm
		s.material_override = _blood_mat
		s.position = p
		_temp(s, 0.4)
		var tw := create_tween()
		tw.tween_property(s, "position", p + Vector3(randf_range(-0.4, 0.4), randf_range(-0.6, 0.3), randf_range(-0.4, 0.4)), 0.4)
