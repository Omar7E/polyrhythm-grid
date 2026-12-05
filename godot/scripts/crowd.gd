extends Node3D
## Keeps a crowd of pedestrians walking the sidewalks around the player; recycles far ones.

var target_count := 26
var _t := 0.0

func spawn_civ(p: Vector3, sex := "", outfit := "") -> Person:
	if sex == "":
		sex = "m" if G.rng.randf() < 0.55 else "f"
	if outfit == "":
		outfit = "suit" if G.rng.randf() < 0.25 else "civ"
	var per := Person.new()
	add_child(per)
	per.setup(sex, A.random_look(G.rng, sex, outfit), outfit, "civ")
	per.place(p, G.rng.randf() * TAU)
	per.despawnable = true
	per.walk_speed = G.rng.randf_range(1.15, 1.55)
	G.people.append(per)
	return per

func _spawn_walker(near: Vector3, min_d: float, max_d: float) -> void:
	var loops: Array = G.world.walk_loops
	for i in 12:
		var r: Rect2 = loops[G.rng.randi() % loops.size()]
		var t := G.rng.randf()
		var p: Vector3 = G.world.sidewalk_point(r, t)
		var d := p.distance_to(near)
		if d < min_d or d > max_d:
			continue
		var per := spawn_civ(p)
		per.loop = r
		per.loop_t = t
		per.loop_dir = 1.0 if G.rng.randf() < 0.5 else -1.0
		per.state = "loop"
		return

func fill(near: Vector3) -> void:
	for i in target_count:
		_spawn_walker(near, 6.0, 110.0)

func _process(dt: float) -> void:
	if not G.started or G.player == null:
		return
	_t -= dt
	if _t > 0.0:
		return
	_t = 0.5
	var pp: Vector3 = G.player.position
	var n := 0
	for p in G.people.duplicate():
		if not p.despawnable:
			continue
		var d: float = p.position.distance_to(pp)
		if d > 150.0 or (not p.alive and d > 90.0) or (p.state == "cower" and d > 70.0):
			G.people.erase(p)
			p.queue_free()
			continue
		if p.alive:
			n += 1
	if n < target_count and G.world.in_city(pp, 60.0):
		_spawn_walker(pp, 55.0, 120.0)
