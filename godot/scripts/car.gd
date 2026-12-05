class_name Car
extends CharacterBody3D
## A car: arcade handling when the player drives, lane following on the street grid when AI drives.

const KINDS := ["NormalCar1", "NormalCar2", "SUV", "Taxi", "SportsCar", "SportsCar2", "NormalCar1", "Taxi"]
var kind := "NormalCar1"
var model: Node3D
var speed := 0.0
var steer := 0.0
var yaw := 0.0
var ai := false
var owned := false
var player_driving := false
var wrecked := false
var path: Array = []
var na := Vector2i.ZERO
var nb := Vector2i.ZERO
var lane := 1.5
var cruise := 11.0
var blocked_t := 0.0
var ghost_t := 0.0
var half := Vector3(0.9, 0.6, 2.0)
var wheelbase := 2.6
var horn_t := 0.0
var driver_sex := "m"
var hits := 0
var body_y := 0.0

func setup(p_kind: String, pos: Vector3, p_yaw: float) -> void:
	kind = p_kind
	model = A.instance("res://assets/cars/%s.obj" % kind)
	add_child(model)
	var ab := A.aabb_of("res://assets/cars/%s.obj" % kind)
	half = ab.size / 2.0
	wheelbase = ab.size.z * 0.62
	# lift the body so wheels sit on the road surface
	model.position.y = -ab.position.y
	collision_layer = 2
	collision_mask = 1 | 2
	motion_mode = CharacterBody3D.MOTION_MODE_FLOATING
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = Vector3(ab.size.x, 0.9, ab.size.z)
	cs.shape = bs
	cs.position = Vector3(0, 0.85, ab.get_center().z)
	add_child(cs)
	yaw = p_yaw
	position = Vector3(pos.x, G.world.ground_y(pos.x, pos.z), pos.z)
	rotation.y = yaw

func forward() -> Vector3:
	return Vector3(sin(yaw), 0, cos(yaw))

func take_control() -> void:
	ai = false
	player_driving = true
	owned = true
	path.clear()
	G.sfx.engine_start()

func release_control() -> void:
	player_driving = false
	speed = 0.0
	G.sfx.engine_stop()

func eject_driver() -> void:
	var side := Vector3(cos(yaw), 0, -sin(yaw))
	var p: Person = G.crowd.spawn_civ(position + side * 1.8, driver_sex)
	if p:
		p.panic(position)
		G.hud.bark(p, ["Hey! That's my car!", "Take it, take it!", "Are you crazy?!"][G.rng.randi() % 3])
	ai = false

func shot() -> void:
	hits += 1
	if ai:
		cruise = 18.0

## Player driving: a bicycle model with grip, a handbrake and simple impacts.
func drive(dt: float, throttle: float, steer_in: float, handbrake: bool) -> void:
	if throttle > 0.0:
		speed += (9.0 if speed >= 0.0 else 20.0) * throttle * dt
	elif throttle < 0.0:
		speed += (-18.0 if speed > 0.5 else -6.0) * -throttle * dt
	else:
		speed = move_toward(speed, 0.0, 2.5 * dt)
	if handbrake:
		speed = move_toward(speed, 0.0, 11.0 * dt)
	speed = clampf(speed, -7.0, 34.0)
	speed -= speed * absf(speed) * 0.0008 * dt * 60.0 * 0.05
	var max_steer := lerpf(0.6, 0.16, clampf(absf(speed) / 30.0, 0.0, 1.0)) * (1.35 if handbrake else 1.0)
	steer = lerpf(steer, steer_in * max_steer, clampf(dt * 7.0, 0.0, 1.0))
	yaw += speed / wheelbase * tan(steer) * dt
	velocity = forward() * speed
	var before := speed
	move_and_slide()
	if get_slide_collision_count() > 0:
		var n := get_slide_collision(0).get_normal()
		var hit := absf(forward().dot(n))
		if hit > 0.35:
			if absf(before) > 7.0:
				G.sfx.crash(position, clampf(absf(before) / 25.0, 0.2, 1.0))
				G.make_noise(position, 25.0, "crash")
			speed = -before * 0.2
	position.y = G.world.ground_y(position.x, position.z)
	rotation = Vector3(0, yaw, steer * -0.08 * clampf(absf(speed) / 20.0, 0.0, 1.0))
	G.sfx.engine(absf(speed), throttle)
	_run_over()

func _run_over() -> void:
	if absf(speed) < 3.0:
		return
	var inv := Basis(Vector3.UP, -yaw)
	for p in G.people:
		if not p.alive:
			continue
		var l: Vector3 = inv * (p.position - position)
		if absf(l.x) < half.x + 0.35 and absf(l.z) < half.z + 0.4:
			p.die("vehicle", position - forward() * 3.0)
			G.sfx.punch(p.position)
			G.mission.on_crime("vehicle", p.position)
			speed *= 0.85

# ---------------------------------------------------------------- AI

func start_ai(a: Vector2i, b: Vector2i, t: float) -> void:
	ai = true
	na = a
	nb = b
	var pa: Vector3 = node_pos(a)
	var pb: Vector3 = node_pos(b)
	var f := (pb - pa).normalized()
	var r := Vector3(-f.z, 0, f.x)
	var p := pa.lerp(pb, t) + r * lane
	yaw = atan2(f.x, f.z)
	position = Vector3(p.x, -0.15, p.z)
	rotation.y = yaw
	speed = cruise * 0.6
	path.clear()
	_plan()

func node_pos(n: Vector2i) -> Vector3:
	return Vector3(G.world.road(n.x), 0, G.world.road(n.y))

func _neighbors(n: Vector2i) -> Array:
	var out := []
	for d in [Vector2i(1, 0), Vector2i(-1, 0), Vector2i(0, 1), Vector2i(0, -1)]:
		var m: Vector2i = n + d
		if m.x >= 0 and m.y >= 0 and m.x <= G.world.NB and m.y <= G.world.NB:
			out.append(m)
	return out

func _plan() -> void:
	var opts := _neighbors(nb)
	opts.erase(na)
	var straight: Vector2i = nb + (nb - na)
	var c: Vector2i
	if opts.has(straight) and G.rng.randf() < 0.5:
		c = straight
	else:
		c = opts[G.rng.randi() % opts.size()]
	var pb := node_pos(nb)
	var f := (pb - node_pos(na)).normalized()
	var f2 := (node_pos(c) - pb).normalized()
	var r := Vector3(-f.z, 0, f.x)
	var r2 := Vector3(-f2.z, 0, f2.x)
	var entry := pb - f * 13.0 + r * lane
	var exit := pb + f2 * 13.0 + r2 * lane
	path.append(entry)
	if f.dot(f2) > 0.9:
		path.append(exit)
	else:
		var ctrl := pb + r * lane + r2 * lane
		for k in range(1, 6):
			var t := k / 5.0
			path.append(entry.lerp(ctrl, t).lerp(ctrl.lerp(exit, t), t))
	na = nb
	nb = c

func _physics_process(dt: float) -> void:
	if not ai or wrecked:
		return
	if path.size() < 3:
		_plan()
	var target: Vector3 = path[0]
	var to := target - position
	to.y = 0.0
	if to.length() < 1.6:
		path.pop_front()
		return
	var want := atan2(to.x, to.z)
	var turn := maxf(0.7, absf(speed) / 4.5)
	yaw = rotate_toward(yaw, want, turn * dt)
	var ts := cruise
	if path.size() > 1:
		var seg: Vector3 = (path[1] - path[0])
		if seg.length() > 0.1 and forward().dot(seg.normalized()) < 0.92 and to.length() < 16.0:
			ts = 5.5
	var blocker = _obstacle()
	if blocker:
		ts = 0.0
		blocked_t += dt
		if blocker == G.player and blocked_t > 3.0 and horn_t <= 0.0:
			horn_t = 6.0
			G.sfx.horn(position)
	else:
		blocked_t = 0.0
	horn_t -= dt
	ghost_t -= dt
	if blocked_t > 7.0 and not (blocker == G.player):
		ghost_t = 2.5
		blocked_t = 0.0
	speed = move_toward(speed, ts, (3.0 if ts > speed else 9.0) * dt)
	position += forward() * speed * dt
	position.y = -0.15
	rotation = Vector3(0, yaw, 0)

func _obstacle():
	var reach := 4.0 + speed * 0.9
	var inv := Basis(Vector3.UP, -yaw)
	if ghost_t <= 0.0:
		for c in G.cars:
			if c == self:
				continue
			var l: Vector3 = inv * (c.position - position)
			if l.z > 0.5 and l.z < reach + half.z * 2.0 and absf(l.x) < 1.9:
				return c
	var pl = G.player
	var pp: Vector3 = pl.position if pl.car == null else pl.car.position
	var lp: Vector3 = inv * (pp - position)
	if lp.z > 0.5 and lp.z < reach + half.z + 1.0 and absf(lp.x) < 2.0:
		return pl
	for p in G.people:
		if not p.alive or p.ko:
			continue
		var l2: Vector3 = inv * (p.position - position)
		if l2.z > 0.5 and l2.z < reach + half.z and absf(l2.x) < 1.6:
			return p
	return null
