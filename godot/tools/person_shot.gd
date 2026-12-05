extends Node
var frames := 0
func _ready():
	get_window().size = Vector2i(1280, 720)
	var env := WorldEnvironment.new(); env.environment = Environment.new()
	env.environment.background_mode = Environment.BG_COLOR; env.environment.background_color = Color(0.5,0.55,0.6)
	env.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR; env.environment.ambient_light_color = Color(0.5,0.5,0.5)
	env.environment.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	add_child(env)
	var sun := DirectionalLight3D.new(); sun.rotation_degrees = Vector3(-40, 20, 0); add_child(sun)
	var rng := RandomNumberGenerator.new(); rng.seed = 3
	var outfits = ["agent", "civ", "guard", "staff", "target", "civ", "suit", "enforcer"]
	for i in outfits.size():
		var sex = "f" if i in [1, 5] else "m"
		var look = A.random_look(rng, sex, outfits[i])
		var m = A.make_person(sex, look)
		m.position = Vector3(i * 1.2 - 4.2, 0, 0)
		add_child(m)
		var ap: AnimationPlayer = m.get_node("AP")
		ap.play(["Idle", "Walk", "Idle", "Idle_Talking", "Idle", "Walk", "Pistol_Aim_Neutral", "Idle"][i])
	var box := MeshInstance3D.new(); box.mesh = BoxMesh.new(); box.position = Vector3(-6, 0.5, 1.5); add_child(box)  # marks +Z
	var cam := Camera3D.new(); add_child(cam); cam.look_at_from_position(Vector3(0, 1.5, 6.5), Vector3(0, 1.0, 0))
	var floor := MeshInstance3D.new(); var pm := PlaneMesh.new(); pm.size = Vector2(30, 30); floor.mesh = pm; add_child(floor)
func _process(_d):
	frames += 1
	if frames == 30:
		var args := OS.get_cmdline_user_args()
		get_viewport().get_texture().get_image().save_png(args[0]); get_tree().quit()
