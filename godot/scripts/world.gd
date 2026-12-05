extends Node3D
## Builds Port Meridian: a 6x6 block grid of streets from the city kit, brick blocks, glass towers,
## a park, the precinct and the Marlowe Hotel, ringed by countryside. Static geometry is batched into
## MultiMeshes per 150 m chunk so far chunks can drop out with visibility ranges.

const P := 72.666          # road centre to road centre
const NB := 6              # blocks per side
const HALF := P * NB / 2.0 # 218
const LOT := P - 18.0      # buildable square inside the sidewalks
const EDGE := HALF + 9.0   # outer edge of the outer sidewalks
const CITY := "res://assets/city/"
const NAT := "res://assets/nature/"
const BUILDINGS := ["Building_Small_1", "Building_Medium_2_001", "Building_Large_2"]

var kinds := {}
var spots := {}
var walk_loops: Array[Rect2] = []
var restricted: Array = []
var lots := {}
var batches := {}
var rng := RandomNumberGenerator.new()
var body: StaticBody3D
var sun: DirectionalLight3D
var env: Environment
var floors := {"concrete": [], "grass": [], "asphalt": []}
var far_box := BoxMesh.new()
var unit_box := BoxMesh.new()

func road(i: int) -> float:
	return -HALF + i * P

func lot(bi: int, bj: int) -> Rect2:
	return Rect2(road(bi) + 9.0, road(bj) + 9.0, LOT, LOT)

func _dist_line(v: float) -> float:
	var k := clampi(roundi((v + HALF) / P), 0, NB)
	return absf(v - road(k))

func on_road(x: float, z: float) -> bool:
	if absf(x) <= HALF + 6.0 and absf(z) <= HALF + 6.0:
		return _dist_line(x) < 6.0 or _dist_line(z) < 6.0
	return x < 0.0 and absf(z) < 6.0 and x > -HALF - 420.0

func ground_y(x: float, z: float) -> float:
	return -0.15 if on_road(x, z) else 0.0

func in_city(p: Vector3, margin := 0.0) -> bool:
	return absf(p.x) < EDGE + margin and absf(p.z) < EDGE + margin

# ------------------------------------------------------------------ batching

func B(cat: String, pos: Vector3) -> Batch:
	var c := Vector2i(floori((pos.x + 1575.0) / 225.0), floori((pos.z + 1575.0) / 225.0))
	var key := "%s|%d|%d" % [cat, c.x, c.y]
	if not batches.has(key):
		batches[key] = {"b": Batch.new(), "cat": cat, "o": Vector3(c.x * 225.0 - 1575.0 + 112.5, 0.0, c.y * 225.0 - 1575.0 + 112.5)}
	return batches[key].b

const CAT := {
	# vis_end, shadow, vis_begin
	"road": [0.0, false, 0.0],
	"bldg": [300.0, true, 0.0],
	"far": [0.0, false, 285.0],
	"prop": [150.0, true, 0.0],
	"small": [70.0, false, 0.0],
	"tree": [250.0, true, 0.0],
	"ltree": [0.0, false, 235.0],
	"ftree": [0.0, false, 0.0],
}

func _flush() -> void:
	for key in batches:
		var e: Dictionary = batches[key]
		var c: Array = CAT[e.cat]
		var mo: Material = null
		if e.cat == "far":
			mo = A.facade(2, Color(0.46, 0.26, 0.2), Color(0.1, 0.12, 0.15), 3.0)
		(e.b as Batch).build(self, e.o, c[0], c[1], c[2], mo)
	batches.clear()

func xf(p: Vector3, rot := 0.0, s := 1.0) -> Transform3D:
	return Transform3D(Basis(Vector3.UP, rot).scaled(Vector3(s, s, s)), p)

# ------------------------------------------------------------------ build

func build() -> void:
	rng.seed = 90210
	unit_box.size = Vector3.ONE
	far_box.size = Vector3.ONE
	body = StaticBody3D.new()
	body.collision_layer = 1
	body.collision_mask = 0
	add_child(body)
	_environment()
	_lod_trees()
	_assign_kinds()
	_roads()
	for bi in NB:
		for bj in NB:
			_block(bi, bj)
	_outskirts()
	_floors()
	_flush()
	_ground_collision()

func _environment() -> void:
	var we := WorldEnvironment.new()
	env = Environment.new()
	var sky := Sky.new()
	var psm := ProceduralSkyMaterial.new()
	psm.sky_top_color = Color(0.22, 0.38, 0.66)
	psm.sky_horizon_color = Color(0.84, 0.76, 0.66)
	psm.ground_horizon_color = Color(0.72, 0.66, 0.58)
	psm.ground_bottom_color = Color(0.25, 0.24, 0.24)
	psm.sun_angle_max = 25.0
	psm.sun_curve = 0.08
	sky.sky_material = psm
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_color = Color(0.66, 0.62, 0.58)
	env.ambient_light_sky_contribution = 0.35
	env.ambient_light_energy = 0.8
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.tonemap_exposure = 0.95
	env.glow_enabled = true
	env.glow_intensity = 0.55
	env.glow_bloom = 0.04
	env.glow_hdr_threshold = 1.1
	env.fog_enabled = true
	env.fog_light_color = Color(0.8, 0.74, 0.66)
	env.fog_density = 0.0007
	env.fog_sky_affect = 0.25
	env.adjustment_enabled = true
	env.adjustment_contrast = 1.06
	env.adjustment_saturation = 1.08
	we.environment = env
	add_child(we)
	sun = DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-34, -38, 0)
	sun.light_color = Color(1.0, 0.88, 0.74)
	sun.light_energy = 1.2
	sun.shadow_enabled = true
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
	sun.directional_shadow_max_distance = 130.0
	sun.shadow_blur = 1.2
	add_child(sun)

func _assign_kinds() -> void:
	for bi in NB:
		for bj in NB:
			kinds[Vector2i(bi, bj)] = "brick"
	for v in [Vector2i(2, 2), Vector2i(2, 3), Vector2i(3, 2), Vector2i(3, 3), Vector2i(3, 1)]:
		kinds[v] = "tower"
	kinds[Vector2i(4, 3)] = "hotel"
	kinds[Vector2i(1, 1)] = "park"
	kinds[Vector2i(1, 3)] = "precinct"
	kinds[Vector2i(4, 1)] = "docks"

# ------------------------------------------------------------------ streets

func _roads() -> void:
	var st := CITY + "Street_4Lane.gltf"
	var ix := CITY + "Street_4WayIntersection.gltf"
	var light := "res://assets/streets/Streetlight_Double.obj"
	var tl := "res://assets/streets/TrafficLight_2.obj"
	for i in NB + 1:
		for j in NB + 1:
			var p := Vector3(road(i), 0, road(j))
			B("road", p).add(ix, xf(p))
			for c in [Vector2(1, 1), Vector2(-1, -1)]:
				var q := p + Vector3(c.x * 7.2, 0, c.y * 7.2)
				if absf(q.x) < HALF + 1.0 and absf(q.z) < HALF + 1.0:
					B("prop", q).add(tl, xf(q, PI if c.x > 0 else 0.0, 5.0))
	for line in NB + 1:
		for seg in NB:
			for k in 8:
				var t := road(seg) + 12.333 + 3.0 + k * 6.0
				var a := Vector3(t, 0, road(line))
				B("road", a).add(st, xf(a))
				var b := Vector3(road(line), 0, t)
				B("road", b).add(st, xf(b, PI / 2.0))
				if k == 1 or k == 6:
					for s in [-1.0, 1.0]:
						B("prop", a).add(light, xf(a + Vector3(0, 0, s * 6.6), 0.0, 6.5))
						B("prop", b).add(light, xf(b + Vector3(s * 6.6, 0, 0), PI / 2.0, 6.5))
	# Highway 9 heading west out of town
	for k in 70:
		var p := Vector3(road(0) - 15.333 - k * 6.0, 0, 0)
		B("road", p).add(st, xf(p))
		if k % 6 == 3:
			B("prop", p).add(light, xf(p + Vector3(0, 0, 6.6), 0.0, 6.5))

# ------------------------------------------------------------------ blocks

func _block(bi: int, bj: int) -> void:
	var r := lot(bi, bj)
	var k: String = kinds[Vector2i(bi, bj)]
	lots[Vector2i(bi, bj)] = {"rect": r, "kind": k}
	walk_loops.append(r.grow(1.5))
	match k:
		"brick":
			floors.concrete.append(r)
			_brick_block(r)
			_street_trees(r)
		"tower":
			floors.concrete.append(r)
			_tower_block(r)
			_street_trees(r)
		"park":
			floors.grass.append(r)
			_park(r)
		"hotel":
			floors.concrete.append(r)
			_hotel(r)
		"precinct":
			floors.concrete.append(r)
			_precinct(r)
		"docks":
			floors.asphalt.append(r)
			_docks(r)

func rot_aabb(a: AABB, rot: float) -> AABB:
	return Transform3D(Basis(Vector3.UP, rot), Vector3.ZERO) * a

func add_box_collider(center: Vector3, size: Vector3, rot := 0.0) -> void:
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = size
	cs.shape = bs
	cs.transform = Transform3D(Basis(Vector3.UP, rot), center)
	body.add_child(cs)

## Line one edge of a lot with prebuilt buildings, fronts to the street. Returns the deepest footprint.
func _row(r: Rect2, side: String, from := 0.0, to := 0.0) -> float:
	var rot: float = {"s": 0.0, "n": PI, "e": PI / 2.0, "w": -PI / 2.0}[side]
	var along_x := side == "s" or side == "n"
	var a0 := (r.position.x if along_x else r.position.y) + from
	var a1 := (r.end.x if along_x else r.end.y) - to
	var cursor := a0 + rng.randf_range(0.0, 2.0)
	var deepest := 0.0
	var tries := 0
	while tries < 12:
		tries += 1
		var bname: String = BUILDINGS[rng.randi() % BUILDINGS.size()]
		var path := CITY + bname + ".gltf"
		var ab := rot_aabb(A.aabb_of(path), rot)
		var w := ab.size.x if along_x else ab.size.z
		if cursor + w > a1:
			continue
		var sy := rng.randf_range(1.0, 1.25) if bname != "Building_Large_2" else 1.0
		var t := Vector3.ZERO
		match side:
			"s":
				t = Vector3(cursor - ab.position.x, 0, r.end.y - ab.end.z)
			"n":
				t = Vector3(cursor - ab.position.x, 0, r.position.y - ab.position.z)
			"e":
				t = Vector3(r.end.x - ab.end.x, 0, cursor - ab.position.z)
			"w":
				t = Vector3(r.position.x - ab.position.x, 0, cursor - ab.position.z)
		var basis := Basis(Vector3.UP, rot) * Basis.from_scale(Vector3(1, sy, 1))
		B("bldg", t).add(path, Transform3D(basis, t))
		var c := t + ab.get_center()
		var size := Vector3(ab.size.x, ab.size.y * sy, ab.size.z)
		c.y = size.y / 2.0
		add_box_collider(c, size - Vector3(0.4, 0, 0.4))
		B("far", c).add_mesh(far_box, Transform3D(Basis.from_scale(size), c))
		deepest = maxf(deepest, ab.size.z if along_x else ab.size.x)
		cursor += w + rng.randf_range(0.3, 4.5)
		tries = 0
	return deepest

func _brick_block(r: Rect2) -> void:
	var dn := _row(r, "n")
	var ds := _row(r, "s")
	_row(r, "e", dn + 1.0, ds + 1.0)
	_row(r, "w", dn + 1.0, ds + 1.0)
	# clutter in the inner yard
	var inner := r.grow(-18.0)
	for i in 6:
		var p := Vector3(rng.randf_range(inner.position.x, inner.end.x), 0, rng.randf_range(inner.position.y, inner.end.y))
		var pick: String = ["res://assets/props/CardboardBoxes_1.gltf", "res://assets/props/Barrier_Trash.gltf", "res://assets/props/Crate.gltf", CITY + "Prop_ACUnit.gltf"][rng.randi() % 4]
		B("prop", p).add(pick, xf(p, rng.randf() * TAU))

func _street_trees(r: Rect2) -> void:
	var g := r.grow(1.2)
	var pts := []
	var n := 3
	for k in n:
		var f := (k + 0.5) / n
		pts.append(Vector3(lerpf(g.position.x, g.end.x, f) + 9.0, 0, g.position.y))
		pts.append(Vector3(lerpf(g.position.x, g.end.x, f) - 9.0, 0, g.end.y))
		pts.append(Vector3(g.position.x, 0, lerpf(g.position.y, g.end.y, f) - 9.0))
		pts.append(Vector3(g.end.x, 0, lerpf(g.position.y, g.end.y, f) + 9.0))
	for p in pts:
		tree(p, rng.randf() * TAU, rng.randf_range(0.55, 0.7), false)
		B("prop", p).add(CITY + "Prop_Planter_Single.gltf", xf(p, 0.0, 0.8))

func tower_box(center: Vector3, size: Vector3, mat: Material) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	mi.mesh = bm
	mi.material_override = mat
	mi.position = center + Vector3(0, size.y / 2.0, 0)
	add_child(mi)
	add_box_collider(mi.position, size)
	return mi

const GLASS := [Color(0.07, 0.12, 0.18), Color(0.1, 0.16, 0.16), Color(0.12, 0.11, 0.1), Color(0.06, 0.09, 0.15)]
const FRAMES := [Color(0.32, 0.34, 0.37), Color(0.62, 0.6, 0.55), Color(0.2, 0.21, 0.23), Color(0.7, 0.66, 0.58), Color(0.45, 0.42, 0.38)]

func _tower_block(r: Rect2) -> void:
	var c := Vector3(r.get_center().x, 0, r.get_center().y)
	var style := rng.randi() % 2
	var m := A.facade(style, FRAMES[rng.randi() % FRAMES.size()], GLASS[rng.randi() % GLASS.size()], rng.randf() * 100.0)
	if rng.randf() < 0.5:
		# podium with one tall tower
		tower_box(c, Vector3(LOT - 6.0, 9.0, LOT - 6.0), A.facade(1, Color(0.55, 0.53, 0.5), Color(0.08, 0.1, 0.12), rng.randf() * 100.0))
		var h := rng.randf_range(80.0, 140.0)
		var tw := tower_box(c + Vector3(0, 9.0, 0), Vector3(30.0, h, 30.0), m)
		if rng.randf() < 0.6:
			tower_box(c + Vector3(0, 9.0 + h, 0), Vector3(20.0, 10.0, 20.0), m)
	else:
		var w := (LOT - 8.0) / 2.0
		for s in [-1.0, 1.0]:
			var h := rng.randf_range(45.0, 95.0)
			var mm := m if s < 0 else A.facade(rng.randi() % 2, FRAMES[rng.randi() % FRAMES.size()], GLASS[rng.randi() % GLASS.size()], rng.randf() * 100.0)
			tower_box(c + Vector3(s * (w / 2.0 + 1.0), 0, 0), Vector3(w, h, LOT - 10.0), mm)
	# plaza edge: bollards and planters along the sidewalk side
	for k in 8:
		var f := (k + 0.5) / 8.0
		var p := Vector3(lerpf(r.position.x, r.end.x, f), 0, r.end.y - 1.0)
		B("small", p).add(CITY + "Prop_Bollard.gltf", xf(p))

func _park(r: Rect2) -> void:
	var c := Vector3(r.get_center().x, 0, r.get_center().y)
	spots.park = c
	# paths
	floors.concrete.append(Rect2(r.position.x, c.z - 2.0, r.size.x, 4.0))
	floors.concrete.append(Rect2(c.x - 2.0, r.position.y, 4.0, r.size.y))
	# fountain
	_fountain(c, 5.0)
	for i in 34:
		var p := Vector3(rng.randf_range(r.position.x + 3, r.end.x - 3), 0, rng.randf_range(r.position.y + 3, r.end.y - 3))
		if absf(p.x - c.x) < 4.5 or absf(p.z - c.z) < 4.5 or p.distance_to(c) < 9.0:
			continue
		if i % 3 == 0:
			B("small", p).add(NAT + "Bush_Common.gltf", xf(p, rng.randf() * TAU, rng.randf_range(0.8, 1.3)))
		else:
			tree(p, rng.randf() * TAU, rng.randf_range(0.8, 1.15), false)
			_trunk(p)
	for i in 40:
		var p := Vector3(rng.randf_range(r.position.x + 2, r.end.x - 2), 0, rng.randf_range(r.position.y + 2, r.end.y - 2))
		if absf(p.x - c.x) < 3.0 or absf(p.z - c.z) < 3.0:
			continue
		B("small", p).add(NAT + ["Flower_3_Group.gltf", "Grass_Common_Tall.gltf", "Fern_1.gltf"][rng.randi() % 3], xf(p, rng.randf() * TAU))

func _trunk(p: Vector3, rad := 0.35) -> void:
	var cs := CollisionShape3D.new()
	var cy := CylinderShape3D.new()
	cy.radius = rad
	cy.height = 4.0
	cs.shape = cy
	cs.position = p + Vector3(0, 2.0, 0)
	body.add_child(cs)

func _fountain(c: Vector3, rad: float) -> void:
	var basin := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = rad
	cm.bottom_radius = rad
	cm.height = 0.7
	basin.mesh = cm
	basin.material_override = A.mat("concrete")
	basin.position = c + Vector3(0, 0.35, 0)
	add_child(basin)
	var water := MeshInstance3D.new()
	var wm := CylinderMesh.new()
	wm.top_radius = rad - 0.35
	wm.bottom_radius = rad - 0.35
	wm.height = 0.1
	water.mesh = wm
	water.material_override = A.mat("water")
	water.position = c + Vector3(0, 0.66, 0)
	add_child(water)
	var col := MeshInstance3D.new()
	var pm := CylinderMesh.new()
	pm.top_radius = 0.35
	pm.bottom_radius = 0.6
	pm.height = 2.4
	col.mesh = pm
	col.material_override = A.mat("concrete")
	col.position = c + Vector3(0, 1.2, 0)
	add_child(col)
	var cs := CollisionShape3D.new()
	var cy := CylinderShape3D.new()
	cy.radius = rad
	cy.height = 0.7
	cs.shape = cy
	cs.position = c + Vector3(0, 0.35, 0)
	body.add_child(cs)

func wall(a: Vector3, b: Vector3, h := 3.2, t := 0.45, m: Material = null) -> void:
	var mid := (a + b) / 2.0
	var wl := a.distance_to(b)
	if wl < 0.1:
		return
	var rot := atan2(b.x - a.x, b.z - a.z)
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(t, h, wl)
	mi.mesh = bm
	mi.material_override = m if m else A.mat("brick")
	mi.transform = Transform3D(Basis(Vector3.UP, rot), mid + Vector3(0, h / 2.0, 0))
	add_child(mi)
	add_box_collider(mid + Vector3(0, h / 2.0, 0), Vector3(t, h, wl), rot)

func sign3d(text: String, pos: Vector3, rot: float, size := 220, col := Color(0.95, 0.8, 0.45)) -> Label3D:
	var l := Label3D.new()
	l.text = text
	l.font_size = size
	l.pixel_size = 0.01
	l.modulate = col
	l.outline_size = 0
	l.position = pos
	l.rotation.y = rot
	l.shaded = false
	l.double_sided = false
	add_child(l)
	return l

func _hotel(r: Rect2) -> void:
	var x0 := r.position.x
	var x1 := r.end.x
	var z0 := r.position.y
	var z1 := r.end.y
	var hotel_d := 24.0
	var hm := A.facade(3, Color(0.78, 0.72, 0.62), Color(0.12, 0.1, 0.08), 11.0)
	tower_box(Vector3((x0 + x1) / 2.0, 0, z0 + hotel_d / 2.0), Vector3(r.size.x, 52.0, hotel_d), hm)
	tower_box(Vector3((x0 + x1) / 2.0, 52.0, z0 + hotel_d / 2.0), Vector3(r.size.x - 10.0, 6.0, hotel_d - 8.0), hm)
	sign3d("THE MARLOWE", Vector3((x0 + x1) / 2.0, 30.0, z0 + hotel_d + 0.05), 0.0, 400)
	sign3d("THE MARLOWE", Vector3(x0 - 0.05, 30.0, z0 + hotel_d / 2.0), -PI / 2.0, 300)
	sign3d("HOTEL", Vector3(x0 - 0.05, 26.0, z0 + hotel_d / 2.0), -PI / 2.0, 160)
	var cx0 := x0
	var cx1 := x1 - 9.0
	var cz0 := z0 + hotel_d
	var cz1 := z1
	var gate := (cx0 + cx1) / 2.0
	# courtyard walls: west, south (front gate), east (service door)
	wall(Vector3(cx0, 0, cz0), Vector3(cx0, 0, cz1))
	wall(Vector3(cx0, 0, cz1), Vector3(gate - 2.6, 0, cz1))
	wall(Vector3(gate + 2.6, 0, cz1), Vector3(cx1, 0, cz1))
	var door_z := cz0 + 8.0
	wall(Vector3(cx1, 0, cz0), Vector3(cx1, 0, door_z - 0.9))
	wall(Vector3(cx1, 0, door_z + 0.9), Vector3(cx1, 0, cz1))
	# gate posts and lanterns
	for s in [-1.0, 1.0]:
		var gp := Vector3(gate + s * 2.9, 0, cz1)
		tower_box(gp, Vector3(0.9, 4.2, 0.9), A.mat("concrete"))
		var lamp := OmniLight3D.new()
		lamp.light_color = Color(1.0, 0.75, 0.45)
		lamp.light_energy = 1.2
		lamp.omni_range = 7.0
		lamp.position = gp + Vector3(0, 4.6, 0.6)
		add_child(lamp)
	sign3d("PRIVATE EVENT", Vector3(gate, 3.6, cz1 + 0.3), 0.0, 60, Color(0.9, 0.85, 0.75))
	# red carpet from the gate to the lobby
	var carpet := MeshInstance3D.new()
	var cbm := BoxMesh.new()
	cbm.size = Vector3(2.2, 0.03, cz1 - cz0)
	carpet.mesh = cbm
	carpet.material_override = A.color_mat(Color(0.45, 0.04, 0.06), 0.9)
	carpet.position = Vector3(gate, 0.02, (cz0 + cz1) / 2.0)
	add_child(carpet)
	var fc := Vector3(gate - 9.0, 0, (cz0 + cz1) / 2.0 + 1.0)
	_fountain(fc, 3.0)
	# the bar along the east wall
	var bar := Vector3(cx1 - 1.6, 0, cz0 + 15.0)
	tower_box(bar, Vector3(1.1, 1.1, 5.0), A.color_mat(Color(0.18, 0.1, 0.06), 0.5))
	var tray := MeshInstance3D.new()
	var tm := CylinderMesh.new()
	tm.top_radius = 0.3
	tm.bottom_radius = 0.3
	tm.height = 0.03
	tray.mesh = tm
	tray.material_override = A.color_mat(Color(0.8, 0.78, 0.72), 0.2)
	tray.position = bar + Vector3(0, 1.13, 1.2)
	add_child(tray)
	for g in 5:
		var glass := MeshInstance3D.new()
		var gm := CylinderMesh.new()
		gm.top_radius = 0.035
		gm.bottom_radius = 0.02
		gm.height = 0.2
		glass.mesh = gm
		glass.material_override = A.color_mat(Color(0.95, 0.85, 0.45), 0.1, 0.3)
		glass.position = bar + Vector3(0.12 * cos(g * 1.3), 1.25, 1.2 + 0.12 * sin(g * 1.3))
		add_child(glass)
	# tables with tablecloths
	var tables := []
	for t in [Vector3(gate + 6.0, 0, cz0 + 9.0), Vector3(gate + 6.0, 0, cz0 + 20.0), Vector3(gate - 16.0, 0, cz0 + 7.0), Vector3(gate - 16.0, 0, cz0 + 22.0), Vector3(gate + 11.0, 0, cz0 + 14.0)]:
		var tb := MeshInstance3D.new()
		var tc := CylinderMesh.new()
		tc.top_radius = 0.75
		tc.bottom_radius = 0.75
		tc.height = 1.0
		tb.mesh = tc
		tb.material_override = A.color_mat(Color(0.92, 0.9, 0.86), 0.8)
		tb.position = t + Vector3(0, 0.5, 0)
		add_child(tb)
		tables.append(t)
	# string lights over the courtyard
	var bulbs := Batch.new()
	var sphere := SphereMesh.new()
	sphere.radius = 0.09
	sphere.height = 0.18
	sphere.material = A.color_mat(Color(1.0, 0.82, 0.5), 0.5, 3.0)
	for line in 4:
		var za := cz0 + 4.0 + line * 7.5
		for k in 30:
			var f := k / 29.0
			var p := Vector3(lerpf(cx0 + 0.5, cx1 - 0.5, f), 4.2 - sin(f * PI * 3.0) * 0.4 - 0.3, za)
			bulbs.add_mesh(sphere, Transform3D(Basis(), p))
	bulbs.build(self, Vector3((cx0 + cx1) / 2.0, 0, (cz0 + cz1) / 2.0), 160.0, false)
	for s in [Vector3(cx0 + 1.0, 0, cz0 + 1.5), Vector3(cx0 + 1.0, 0, cz1 - 1.5), Vector3(cx1 - 1.0, 0, cz1 - 1.5)]:
		B("small", s).add(CITY + "Prop_Planter_Single.gltf", xf(s))
		B("small", s).add(NAT + "Bush_Common.gltf", xf(s + Vector3(0, 0.5, 0), 0.0, 0.8))
	# service alley: containers, crates, bins
	var ax := (cx1 + x1) / 2.0
	B("prop", Vector3(ax, 0, cz0 + 20)).add("res://assets/props/Container_Long.gltf", xf(Vector3(ax + 1.5, 0, cz0 + 24.0), PI / 2.0))
	add_box_collider(Vector3(ax + 1.5, 1.1, cz0 + 24.0), Vector3(2.1, 2.2, 4.4))
	B("prop", Vector3(ax, 0, cz0 + 4)).add("res://assets/props/Barrier_Trash.gltf", xf(Vector3(ax + 2.5, 0, cz0 + 3.0), PI / 2.0))
	for k in 4:
		var p := Vector3(ax + rng.randf_range(-2.5, 2.5), 0, cz0 + 12.0 + k * 1.1)
		B("prop", p).add("res://assets/props/Crate.gltf", xf(p, rng.randf() * TAU, 1.2))
	sign3d("STAFF ONLY", Vector3(cx1 + 0.3, 2.4, door_z), PI / 2.0, 40, Color(0.9, 0.9, 0.9))
	restricted.append({"rect": Rect2(cx0, cz0, cx1 - cx0, cz1 - cz0), "allow": ["guard", "staff"], "name": "Marlowe garden"})
	spots.hotel_gate = Vector3(gate, 0, cz1 + 2.0)
	spots.gate_l = Vector3(gate - 2.0, 0, cz1 - 1.2)
	spots.gate_r = Vector3(gate + 2.0, 0, cz1 - 1.2)
	spots.fountain = fc + Vector3(0, 0, 4.2)
	spots.bar = bar + Vector3(-1.3, 0, 1.2)
	spots.bar_tray = bar + Vector3(-0.9, 0, 1.2)
	spots.lobby = Vector3(gate, 0, cz0 + 1.5)
	spots.terrace = Vector3(gate + 11.0, 0, cz0 + 16.0)
	spots.service_door = Vector3(cx1, 0, door_z)
	spots.alley_smoke = Vector3(cx1 + 2.0, 0, door_z + 2.5)
	spots.alley_mouth = Vector3(ax, 0, cz1 + 1.0)
	spots.hotel_center = Vector3((cx0 + cx1) / 2.0, 0, (cz0 + cz1) / 2.0)
	spots.court = Rect2(cx0, cz0, cx1 - cx0, cz1 - cz0)
	spots.tables = tables
	spots.patrol_a = [Vector3(cx0 + 3, 0, cz0 + 3), Vector3(cx0 + 3, 0, cz1 - 3), Vector3(gate - 4, 0, cz1 - 3), Vector3(gate - 4, 0, cz0 + 3)]
	spots.patrol_b = [Vector3(cx1 - 3, 0, cz1 - 3), Vector3(gate + 4, 0, cz1 - 3), Vector3(gate + 4, 0, cz0 + 4), Vector3(cx1 - 4, 0, cz0 + 4)]

func _precinct(r: Rect2) -> void:
	var x0 := r.position.x
	var z0 := r.position.y
	var pm := A.facade(1, Color(0.62, 0.64, 0.66), Color(0.08, 0.11, 0.15), 5.0)
	tower_box(Vector3(r.get_center().x, 0, z0 + 15.0), Vector3(r.size.x - 4.0, 20.0, 26.0), pm)
	sign3d("PORT MERIDIAN POLICE", Vector3(r.get_center().x, 16.0, z0 + 28.05), 0.0, 240, Color(0.85, 0.9, 1.0))
	# lot with parked cruisers
	floors.asphalt.append(Rect2(x0 + 2.0, z0 + 30.0, r.size.x - 4.0, r.size.y - 32.0))
	spots.cop_parking = [Vector3(x0 + 10, 0, z0 + 40), Vector3(x0 + 16, 0, z0 + 40), Vector3(x0 + 22, 0, z0 + 40)]
	# bounty board on the front sidewalk
	var bp := Vector3(r.get_center().x + 12.0, 0, r.end.y + 1.2)
	var board := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(2.6, 1.7, 0.12)
	board.mesh = bm
	board.material_override = A.color_mat(Color(0.32, 0.22, 0.14), 0.9)
	board.position = bp + Vector3(0, 1.5, 0)
	add_child(board)
	for s in [-1.0, 1.0]:
		var post := MeshInstance3D.new()
		var pmh := BoxMesh.new()
		pmh.size = Vector3(0.12, 2.4, 0.12)
		post.mesh = pmh
		post.material_override = A.color_mat(Color(0.2, 0.2, 0.22), 0.6)
		post.position = bp + Vector3(s * 1.2, 1.2, 0)
		add_child(post)
	for k in 4:
		var paper := MeshInstance3D.new()
		var pq := QuadMesh.new()
		pq.size = Vector2(0.5, 0.65)
		paper.mesh = pq
		paper.material_override = A.color_mat(Color(0.92, 0.88, 0.76), 0.95)
		paper.position = bp + Vector3(-0.9 + k * 0.6, 1.5 + (0.05 if k % 2 else -0.05), 0.065)
		add_child(paper)
	sign3d("WANTED", Vector3(bp.x, 2.55, bp.z + 0.07), 0.0, 50, Color(0.95, 0.25, 0.2))
	add_box_collider(bp + Vector3(0, 1.2, 0), Vector3(2.6, 2.4, 0.2))
	spots.board = bp + Vector3(0, 0, 1.0)

func _docks(r: Rect2) -> void:
	# a freight yard: stacked containers and barriers, where one of the bounties hides out
	var c := Vector3(r.get_center().x, 0, r.get_center().y)
	spots.yard = c
	for i in 14:
		var p := Vector3(rng.randf_range(r.position.x + 5, r.end.x - 5), 0, rng.randf_range(r.position.y + 5, r.end.y - 5))
		if p.distance_to(c) < 8.0:
			continue
		var rot := (rng.randi() % 2) * PI / 2.0
		var stack := rng.randi() % 2 + 1
		for s in stack:
			B("prop", p).add("res://assets/props/Container_Long.gltf", xf(p + Vector3(0, s * 2.13, 0), rot))
		var sz := rot_aabb(A.aabb_of("res://assets/props/Container_Long.gltf"), rot).size
		add_box_collider(p + Vector3(0, stack * 1.07, 0), Vector3(sz.x, stack * 2.13, sz.z))
	for k in 6:
		var p := Vector3(lerpf(r.position.x + 4, r.end.x - 4, k / 5.0), 0, r.end.y - 0.5)
		B("prop", p).add("res://assets/props/Barrier_Large.gltf", xf(p))
	wall(Vector3(r.position.x, 0, r.position.y), Vector3(r.end.x, 0, r.position.y), 2.4, 0.3, A.mat("concrete"))

# ------------------------------------------------------------------ countryside

var lod_common: ArrayMesh
var lod_pine: ArrayMesh

func _lod_trees() -> void:
	var bark := A.color_mat(Color(0.25, 0.18, 0.12), 0.95)
	var trunk := CylinderMesh.new()
	trunk.top_radius = 0.18
	trunk.bottom_radius = 0.28
	trunk.height = 3.0
	trunk.radial_segments = 5
	trunk.rings = 1
	var crown := SphereMesh.new()
	crown.radius = 2.3
	crown.height = 4.2
	crown.radial_segments = 8
	crown.rings = 4
	var cone := CylinderMesh.new()
	cone.top_radius = 0.0
	cone.bottom_radius = 2.2
	cone.height = 5.6
	cone.radial_segments = 7
	cone.rings = 1
	for kind in ["common", "pine"]:
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		st.append_from(trunk, 0, Transform3D(Basis(), Vector3(0, 1.5, 0)))
		var am := st.commit()
		am.surface_set_material(0, bark)
		var st2 := SurfaceTool.new()
		st2.begin(Mesh.PRIMITIVE_TRIANGLES)
		if kind == "common":
			st2.append_from(crown, 0, Transform3D(Basis(), Vector3(0, 4.9, 0)))
		else:
			st2.append_from(cone, 0, Transform3D(Basis(), Vector3(0, 4.4, 0)))
		st2.commit(am)
		am.surface_set_material(1, A.color_mat(Color(0.2, 0.33, 0.12) if kind == "common" else Color(0.12, 0.24, 0.12), 0.95))
		if kind == "common":
			lod_common = am
		else:
			lod_pine = am

func tree(p: Vector3, rot: float, s: float, pine: bool, real := true) -> void:
	var path := NAT + ("Pine_%d.gltf" if pine else "CommonTree_%d.gltf") % (rng.randi() % 5 + 1)
	var t := xf(p, rot, s)
	if real:
		B("tree", p).add(path, t)
		B("ltree", p).add_mesh(lod_pine if pine else lod_common, t)
	else:
		B("ftree", p).add_mesh(lod_pine if pine else lod_common, t)

func _outskirts() -> void:
	var pines := []
	for i in 5:
		pines.append(NAT + "Pine_%d.gltf" % (i + 1))
	var commons := []
	for i in 5:
		commons.append(NAT + "CommonTree_%d.gltf" % (i + 1))
	var n := 0
	# forests: clusters of trees, pines to the north, broadleaf elsewhere
	for c in 46:
		var a := rng.randf() * TAU
		var d := rng.randf_range(EDGE + 60.0, 820.0)
		var cc := Vector3(cos(a) * d, 0, sin(a) * d)
		var pine := cc.z < -150.0 or rng.randf() < 0.3
		var count := rng.randi_range(14, 34)
		for k in count:
			var p := cc + Vector3(rng.randfn(0.0, 26.0), 0, rng.randfn(0.0, 26.0))
			if in_city(p, 16.0) or (absf(p.z) < 16.0 and p.x < 0.0) or p.length() > 960.0:
				continue
			var near := p.length() < 560.0
			tree(p, rng.randf() * TAU, rng.randf_range(0.9, 1.6), pine, near)
			if near:
				_trunk(p, 0.4)
			n += 1
	# lone trees along the fields and the highway
	for i in 260:
		var p := Vector3(rng.randf_range(-800, 800), 0, rng.randf_range(-800, 800))
		if in_city(p, 14.0) or (absf(p.z) < 16.0 and p.x < 0.0):
			continue
		var near := p.length() < 560.0
		tree(p, rng.randf() * TAU, rng.randf_range(0.8, 1.4), rng.randf() < 0.3, near)
		if near:
			_trunk(p, 0.4)
		n += 1
	print("outskirts trees ", n)
	for i in 160:
		var p := Vector3(rng.randf_range(-700, 700), 0, rng.randf_range(-700, 700))
		if in_city(p, 10.0) or (absf(p.z) < 12.0 and p.x < 0.0):
			continue
		var pick: String = [NAT + "Rock_Medium_%d.gltf" % (rng.randi() % 3 + 1), NAT + "Bush_Common.gltf", NAT + "Grass_Common_Tall.gltf"][rng.randi() % 3]
		B("prop", p).add(pick, xf(p, rng.randf() * TAU, rng.randf_range(0.8, 1.8)))
	# far hills: giant rocks sunk into the ground, softened by fog
	for i in 28:
		var a := i * TAU / 28.0 + rng.randf_range(-0.05, 0.05)
		var d := rng.randf_range(1150.0, 1350.0)
		var p := Vector3(cos(a) * d, -rng.randf_range(10.0, 30.0), sin(a) * d)
		B("ftree", p).add(NAT + "Rock_Medium_%d.gltf" % (i % 3 + 1), Transform3D(Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3(rng.randf_range(70, 110), rng.randf_range(45, 80), rng.randf_range(70, 110))), p))
	spots.county_line = Vector3(road(0) - 400.0, 0, -3.0)
	sign3d("HIGHWAY 9  ·  SAN YSIDRO VALLEY 12", Vector3(road(0) - 60.0, 4.0, 9.5), PI / 2.0, 90, Color(0.95, 0.95, 0.9))

# ------------------------------------------------------------------ floors & ground

func _floors() -> void:
	var plane := PlaneMesh.new()
	plane.size = Vector2.ONE
	var groups := {
		"concrete": [floors.concrete, A.mat("concrete"), -0.02],
		"grass": [floors.grass, A.mat("grass"), -0.015],
		"asphalt": [floors.asphalt, A.color_mat(Color(0.16, 0.16, 0.17), 0.95), -0.012],
	}
	for k in groups:
		var g: Array = groups[k]
		var rects: Array = g[0]
		if rects.is_empty():
			continue
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.mesh = plane
		mm.instance_count = rects.size()
		for i in rects.size():
			var r: Rect2 = rects[i]
			mm.set_instance_transform(i, Transform3D(Basis.from_scale(Vector3(r.size.x, 1, r.size.y)), Vector3(r.get_center().x, g[2] + i * 0.0005, r.get_center().y)))
		var mi := MultiMeshInstance3D.new()
		mi.multimesh = mm
		mi.material_override = g[1]
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(mi)
	# countryside grass around the city, leaving Highway 9 open
	var E := EDGE
	for rr in [Rect2(-1500, -1500, 3000, 1500 - E), Rect2(-1500, E, 3000, 1500 - E), Rect2(E, -E, 1500 - E, 2 * E), Rect2(-1500, -E, 1500 - E, E - 6.0), Rect2(-1500, 6.0, 1500 - E, E - 6.0)]:
		var mi := MeshInstance3D.new()
		var pm := PlaneMesh.new()
		pm.size = rr.size
		mi.mesh = pm
		mi.material_override = A.mat("grass")
		mi.position = Vector3(rr.get_center().x, -0.01, rr.get_center().y)
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(mi)

func _ground_collision() -> void:
	var cs := CollisionShape3D.new()
	cs.shape = WorldBoundaryShape3D.new()
	cs.position = Vector3(0, -0.15, 0)
	body.add_child(cs)
	# raised blocks (sidewalk height) everywhere that is not asphalt
	for bi in NB:
		for bj in NB:
			var x0 := road(bi) + 6.0
			var z0 := road(bj) + 6.0
			add_box_collider(Vector3(x0 + (P - 12.0) / 2.0, -1.0, z0 + (P - 12.0) / 2.0), Vector3(P - 12.0, 2.0, P - 12.0))
	var E := HALF + 6.0
	for rr in [Rect2(-1500, -1500, 3000, 1500 - E), Rect2(-1500, E, 3000, 1500 - E), Rect2(E, -E, 1500 - E, 2 * E), Rect2(-1500, -E, 1500 - E, E - 6.0), Rect2(-1500, 6.0, 1500 - E, E - 6.0)]:
		add_box_collider(Vector3(rr.get_center().x, -1.0, rr.get_center().y), Vector3(rr.size.x, 2.0, rr.size.y))
	# invisible boundary so nobody walks off the map
	for s in [Vector3(1, 0, 0), Vector3(-1, 0, 0), Vector3(0, 0, 1), Vector3(0, 0, -1)]:
		add_box_collider(s * 980.0 + Vector3(0, 20, 0), Vector3(4 if s.x != 0 else 2000, 40, 4 if s.z != 0 else 2000))

## Nearest sidewalk loop point, for spawning pedestrians.
func sidewalk_point(rect: Rect2, t: float) -> Vector3:
	var per := 2.0 * (rect.size.x + rect.size.y)
	var d := fposmod(t, 1.0) * per
	if d < rect.size.x:
		return Vector3(rect.position.x + d, 0, rect.position.y)
	d -= rect.size.x
	if d < rect.size.y:
		return Vector3(rect.end.x, 0, rect.position.y + d)
	d -= rect.size.y
	if d < rect.size.x:
		return Vector3(rect.end.x - d, 0, rect.end.y)
	d -= rect.size.x
	return Vector3(rect.position.x, 0, rect.end.y - d)

func restricted_at(p: Vector3) -> Dictionary:
	for r in restricted:
		if (r.rect as Rect2).has_point(Vector2(p.x, p.z)):
			return r
	return {}
