extends Node
# Scripted playthrough with screenshots: godot res://tools/play.tscn -- OUTPREFIX
var out := ""
var t := 0.0
var step := 0
var wait := 0.0
var shots := 0

func _ready():
	out = OS.get_cmdline_user_args()[0]
	get_window().size = Vector2i(1280, 720)
	add_child(load("res://scenes/main.tscn").instantiate())

func shot(name: String):
	get_viewport().get_texture().get_image().save_png("%s_%02d_%s.png" % [out, shots, name])
	print("SHOT ", shots, " ", name, " prims ", RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME), " draws ", RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME), " fps ", Engine.get_frames_per_second())
	shots += 1

func tp(p: Vector3, yaw: float):
	G.player.spawn_at(p, yaw)

func _process(dt):
	if G.mission == null or G.hud == null or G.hud.loading_l.visible:
		return
	wait -= dt
	if wait > 0.0:
		return
	var s = G.world.spots
	match step:
		0: wait = 1.5
		1: shot("title"); G.mission.begin(); wait = 2.0
		2: shot("start"); tp(s.odette + Vector3(-2.2, 0, 0), PI / 2.0); G.player.cam_yaw = -PI / 2.0 + 0.5; wait = 1.0
		3: G.mission._odette_talk(); wait = 2.0
		4: shot("odette"); G.hud._line_t = 0.01; wait = 0.5
		5: G.hud._line_t = 0.01; wait = 0.5
		6: shot("choices"); G.hud._pick(2, G.hud._choice_entry); wait = 0.3
		7:
			if G.hud.talking():
				G.hud._line_t = 0.01; wait = 0.3; return
			print("stage ", G.mission.stage)
			tp(s.hotel_gate + Vector3(-6, 0, 9), PI); G.player.cam_yaw = 0.3; wait = 2.0
		8: shot("marlowe_gate"); tp(G.mission._crates_pos() + Vector3(-1.5, 0, 0), PI / 2.0); wait = 1.5
		9: shot("alley"); G.mission._take_poison(); G.player.set_disguise("staff"); tp(s.bar_tray + Vector3(0, 0, 1.2), PI); wait = 1.5
		10: shot("bar"); G.mission._poison_tray(); var h = G.mission.hale; h.route_i = 0; h.wait_t = 0.0; h.place(s.bar + Vector3(0, 0, 2.0), PI); tp(s.hotel_center + Vector3(-12, 0, 6), PI / 2.0); G.player.cam_yaw = -PI / 2.0; Engine.time_scale = 4.0; wait = 1.0
		11:
			if G.mission.hale.alive and t < 400.0:
				t += dt; return
			Engine.time_scale = 1.0
			print("hale dead ", not G.mission.hale.alive, " stage ", G.mission.stage, " stats ", G.mission.stats)
			wait = 1.0
		12: shot("hale_down"); tp(Vector3(-40, 0, 140), 0.0); wait = 1.5
		13: shot("result"); print("money ", G.money); G.hud.result.get_child(2).get_child(G.hud.result.get_child(2).get_child_count() - 1).pressed.emit(); tp(G.world.spots.car_start + Vector3(-2.5, 0, -2.0), PI / 2.0); wait = 1.0
		14:
			for c in G.cars:
				if c.owned: G.player.enter_car(c)
			wait = 1.0
		15: Input.action_press("move_f"); wait = 3.0
		16: shot("driving"); Input.action_release("move_f"); G.hud._show_map = true; wait = 0.5
		17: shot("map"); G.hud._show_map = false; G.player.exit_car(); tp(Vector3(10, 0, -80), 0.0); G.player.cam_yaw = PI + 0.4; wait = 1.5
		18: shot("towers"); G.mission._board(); wait = 0.2
		19: G.hud._line_t = 0.01; wait = 0.4
		20: shot("board"); G.hud._pick(0, G.hud._choice_entry); wait = 0.3
		21:
			if G.hud.talking():
				G.hud._line_t = 0.01; wait = 0.3; return
			tp(G.world.spots.yard + Vector3(0, 0, 12), PI); G.player.cam_yaw = 0.0; wait = 2.0
		22: shot("yard"); Input.action_press("aim"); wait = 0.6
		23: shot("aim"); Input.action_press("shoot"); wait = 0.2
		24: Input.action_release("shoot"); wait = 2.5
		25: shot("fight"); Input.action_release("aim"); print("health ", G.player.health); get_tree().quit()
	step += 1
