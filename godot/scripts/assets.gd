extends Node
## Asset cache: meshes pulled out of glTF/OBJ files for batching, dressed people, shared materials.

var _res := {}
var _meshes := {}
var _fixed := {}
var _anim_lib: AnimationLibrary
var person_shader: Shader = preload("res://shaders/person.gdshader")
var facade_shader: Shader = preload("res://shaders/facade.gdshader")
var masks := {
	"m": preload("res://assets/chars/T_Male_ClothMask.png"),
	"f": preload("res://assets/chars/T_Female_ClothMask.png"),
}
const CHAR := {
	"m": "res://assets/chars/Superhero_Male_FullBody.gltf",
	"f": "res://assets/chars/Superhero_Female_FullBody.gltf",
}
const LOOPED := ["Idle", "Walk", "Walk_Formal", "Jog_Fwd", "Sprint", "Crouch_Idle", "Crouch_Fwd",
	"Driving", "Idle_Talking", "Pistol_Idle", "Pistol_Aim_Neutral", "Sitting_Idle", "Sitting_Talking", "Idle_Torch"]

func res(path: String) -> Resource:
	if not _res.has(path):
		_res[path] = load(path)
	return _res[path]

func _fix_mesh(m: Mesh) -> void:
	if _fixed.has(m):
		return
	_fixed[m] = true
	for s in m.get_surface_count():
		var mat := m.surface_get_material(s)
		if mat is BaseMaterial3D:
			# the kit stores Unreal masks in vertex colours; they are not meant as albedo
			mat.vertex_color_use_as_albedo = false
			# the ORM maps pack AO in red; read as metallic it turns everything into a sky mirror
			mat.metallic = 0.0
			mat.metallic_texture = null
			mat.metallic_specular = 0.4

## Every mesh in a glTF scene (or a bare OBJ mesh) with its transform relative to the file's root.
func meshes_of(path: String) -> Array:
	if _meshes.has(path):
		return _meshes[path]
	var out := []
	var r = res(path)
	if r is Mesh:
		_fix_mesh(r)
		out.append({"mesh": r, "xf": Transform3D()})
	elif r is PackedScene:
		var n: Node = r.instantiate()
		_collect(n, Transform3D(), out)
		n.free()
	_meshes[path] = out
	return out

func _collect(n: Node, xf: Transform3D, out: Array) -> void:
	var t := xf
	if n is Node3D:
		t = xf * (n as Node3D).transform
	if n is MeshInstance3D and (n as MeshInstance3D).mesh:
		_fix_mesh(n.mesh)
		out.append({"mesh": n.mesh, "xf": t})
	for c in n.get_children():
		_collect(c, t, out)

func aabb_of(path: String) -> AABB:
	var a := AABB()
	var first := true
	for e in meshes_of(path):
		var b: AABB = e.xf * (e.mesh as Mesh).get_aabb()
		if first:
			a = b
			first = false
		else:
			a = a.merge(b)
	return a

## A standalone MeshInstance3D tree for one asset (used for cars and props that move).
func instance(path: String) -> Node3D:
	var root := Node3D.new()
	for e in meshes_of(path):
		var mi := MeshInstance3D.new()
		mi.mesh = e.mesh
		mi.transform = e.xf
		root.add_child(mi)
	return root

func anims() -> AnimationLibrary:
	if _anim_lib == null:
		var n: Node = res("res://assets/anims/UAL1_Standard.glb").instantiate()
		var ap: AnimationPlayer = n.find_children("*", "AnimationPlayer", true, false)[0]
		_anim_lib = ap.get_animation_library("")
		for nm in LOOPED:
			if _anim_lib.has_animation(nm):
				_anim_lib.get_animation(nm).loop_mode = Animation.LOOP_LINEAR
		n.free()
	return _anim_lib

# ---------------------------------------------------------------- people

const SKIN := [Color(1, 1, 1), Color(0.93, 0.82, 0.74), Color(0.78, 0.6, 0.48), Color(0.58, 0.42, 0.32), Color(0.42, 0.3, 0.23)]
const HAIR_COL := [Color(0.08, 0.06, 0.05), Color(0.22, 0.14, 0.08), Color(0.45, 0.3, 0.16), Color(0.75, 0.6, 0.38), Color(0.55, 0.55, 0.55)]
const OUTFITS := {
	# top, pants, shoes, inner
	"agent": [Color(0.07, 0.07, 0.08), Color(0.07, 0.07, 0.08), Color(0.03, 0.03, 0.03), Color(0.9, 0.9, 0.88)],
	"guard": [Color(0.1, 0.11, 0.13), Color(0.1, 0.11, 0.13), Color(0.03, 0.03, 0.03), Color(0.1, 0.11, 0.13)],
	"staff": [Color(0.86, 0.85, 0.8), Color(0.08, 0.08, 0.09), Color(0.03, 0.03, 0.03), Color(0.55, 0.08, 0.1)],
	"target": [Color(0.88, 0.86, 0.8), Color(0.88, 0.86, 0.8), Color(0.35, 0.22, 0.12), Color(0.35, 0.5, 0.75)],
	"enforcer": [Color(0.2, 0.05, 0.06), Color(0.08, 0.08, 0.09), Color(0.03, 0.03, 0.03), Color(0.08, 0.08, 0.09)],
	"police": [Color(0.1, 0.16, 0.32), Color(0.08, 0.1, 0.2), Color(0.03, 0.03, 0.03), Color(0.1, 0.16, 0.32)],
	"bare": [Color(0.55, 0.55, 0.55), Color(0.3, 0.3, 0.32), Color(0.2, 0.2, 0.2), Color(0.55, 0.55, 0.55)],
}

func random_look(rng: RandomNumberGenerator, sex: String, outfit := "civ") -> Dictionary:
	var look := {
		"skin": SKIN[rng.randi() % SKIN.size()],
		"hair_color": HAIR_COL[rng.randi() % HAIR_COL.size()],
	}
	if sex == "m":
		look.hair = ["Hair_SimpleParted", "Hair_Buzzed", "Hair_Buzzed", "Hair_SimpleParted"][rng.randi() % 4]
		look.beard = rng.randf() < 0.3
	else:
		look.hair = ["Hair_Long", "Hair_Buns", "Hair_Long"][rng.randi() % 3]
		look.beard = false
	if outfit == "civ":
		var tops := [Color(0.62, 0.15, 0.13), Color(0.16, 0.28, 0.5), Color(0.85, 0.83, 0.78), Color(0.2, 0.38, 0.26), Color(0.55, 0.48, 0.38), Color(0.12, 0.12, 0.13), Color(0.72, 0.6, 0.25), Color(0.4, 0.22, 0.38), Color(0.32, 0.36, 0.4)]
		var pants := [Color(0.16, 0.22, 0.36), Color(0.12, 0.12, 0.13), Color(0.42, 0.36, 0.28), Color(0.25, 0.27, 0.3), Color(0.2, 0.28, 0.45)]
		var shoes := [Color(0.05, 0.05, 0.05), Color(0.85, 0.85, 0.85), Color(0.3, 0.18, 0.1)]
		var top: Color = tops[rng.randi() % tops.size()]
		look.colors = [top, pants[rng.randi() % pants.size()], shoes[rng.randi() % shoes.size()], top.lightened(0.15) if rng.randf() < 0.6 else Color(0.9, 0.9, 0.88)]
	elif outfit == "suit":
		var s: Color = [Color(0.1, 0.12, 0.18), Color(0.16, 0.16, 0.17), Color(0.25, 0.2, 0.16), Color(0.05, 0.05, 0.06)][rng.randi() % 4]
		look.colors = [s, s, Color(0.04, 0.03, 0.03), [Color(0.9, 0.9, 0.88), Color(0.6, 0.7, 0.85), Color(0.55, 0.1, 0.12)][rng.randi() % 3]]
	else:
		look.colors = OUTFITS[outfit].duplicate()
	return look

func make_person(sex: String, look: Dictionary) -> Node3D:
	var model: Node3D = res(CHAR[sex]).instantiate()
	var sk: Skeleton3D = model.find_children("*", "Skeleton3D", true, false)[0]
	for mi in sk.get_children():
		if mi is MeshInstance3D:
			var src = mi.mesh.surface_get_material(0)
			if src is StandardMaterial3D and String(src.resource_name).begins_with("MI_Superhero"):
				var sm := ShaderMaterial.new()
				sm.shader = person_shader
				sm.set_shader_parameter("albedo_tex", src.albedo_texture)
				sm.set_shader_parameter("normal_tex", src.normal_texture)
				sm.set_shader_parameter("mask_tex", masks[sex])
				mi.material_override = sm
				model.set_meta("body_mat", sm)
	var hairs := []
	if look.get("hair", "") != "":
		hairs.append(look.hair)
	if look.get("beard", false):
		hairs.append("Hair_Beard")
	for h in hairs:
		var hs: Node = res("res://assets/hair/%s.gltf" % h).instantiate()
		for mi in hs.find_children("*", "MeshInstance3D", true, false):
			var skin_res: Skin = mi.skin
			mi.get_parent().remove_child(mi)
			mi.owner = null
			sk.add_child(mi)
			mi.skeleton = NodePath("..")
			mi.skin = skin_res
			var hm: StandardMaterial3D = (mi.mesh.surface_get_material(0) as StandardMaterial3D).duplicate()
			hm.albedo_color = look.hair_color
			mi.material_override = hm
		hs.free()
	apply_look(model, look)
	var ap := AnimationPlayer.new()
	ap.name = "AP"
	model.add_child(ap)
	ap.add_animation_library("", anims())
	return model

func apply_look(model: Node3D, look: Dictionary) -> void:
	var sm: ShaderMaterial = model.get_meta("body_mat")
	var c: Array = look.colors
	sm.set_shader_parameter("top_color", c[0])
	sm.set_shader_parameter("pants_color", c[1])
	sm.set_shader_parameter("shoes_color", c[2])
	sm.set_shader_parameter("inner_color", c[3])
	sm.set_shader_parameter("skin_tint", look.skin)

# ---------------------------------------------------------------- materials

var _mats := {}
func mat(key: String) -> Material:
	if _mats.has(key):
		return _mats[key]
	var m: Material
	match key:
		"concrete":
			var s := StandardMaterial3D.new()
			s.albedo_texture = res("res://assets/city/T_Concrete_BaseColor.png")
			s.normal_enabled = true
			s.normal_texture = res("res://assets/city/T_Concrete_Normal.png")
			s.uv1_triplanar = true
			s.uv1_world_triplanar = true
			s.uv1_scale = Vector3(0.25, 0.25, 0.25)
			s.roughness = 0.9
			m = s
		"brick":
			var s := StandardMaterial3D.new()
			s.albedo_texture = res("res://assets/city/T_RedBrick_BaseColor.png")
			s.normal_enabled = true
			s.normal_texture = res("res://assets/city/T_RedBrick_Normal.png")
			s.uv1_triplanar = true
			s.uv1_world_triplanar = true
			s.uv1_scale = Vector3(0.33, 0.33, 0.33)
			s.roughness = 0.9
			m = s
		"grass":
			var sm := ShaderMaterial.new()
			sm.shader = preload("res://shaders/grass.gdshader")
			m = sm
		"water":
			var s := StandardMaterial3D.new()
			s.albedo_color = Color(0.12, 0.25, 0.3, 0.85)
			s.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
			s.roughness = 0.05
			s.metallic = 0.3
			m = s
		_:
			var s := StandardMaterial3D.new()
			m = s
	_mats[key] = m
	return m

func color_mat(c: Color, rough := 0.8, emit := 0.0) -> StandardMaterial3D:
	var key := "c_%s_%s_%s" % [c.to_html(), rough, emit]
	if _mats.has(key):
		return _mats[key]
	var s := StandardMaterial3D.new()
	s.albedo_color = c
	s.roughness = rough
	if emit > 0.0:
		s.emission_enabled = true
		s.emission = c
		s.emission_energy_multiplier = emit
	_mats[key] = s
	return s

func facade(style: int, frame: Color, glass: Color, seed: float) -> ShaderMaterial:
	var key := "f_%d_%s_%s_%d" % [style, frame.to_html(), glass.to_html(), int(seed)]
	if _mats.has(key):
		return _mats[key]
	var sm := ShaderMaterial.new()
	sm.shader = facade_shader
	sm.set_shader_parameter("style", float(style))
	sm.set_shader_parameter("frame_color", frame)
	sm.set_shader_parameter("glass_color", glass)
	sm.set_shader_parameter("seed", seed)
	_mats[key] = sm
	return sm
