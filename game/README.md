# Pale Ledger

An open-world contract-killer game that runs in the browser. It's set in present-day Meridian County.

You're a professional working one continuous county. The rural San Ysidro valley in the west has a small town, a ranch, a lakeside chapel and a militia camp. Highway 9 runs east through a mountain pass to Port Meridian, a coastal city with a business district, a harbour, a police precinct, nightclubs and a park.

Every target keeps a daily routine. You can learn it, get in under a disguise, set up an "accident", and leave before anyone works out what happened. Or you can go in loud and have the police hunt you across the map.

![Title](docs/title.jpg)
![The valley town at golden hour](docs/street.jpg)
![Riding out](docs/ride.jpg)

## Play

```bash
cd game
npm install
npm run dev      # builds and serves on http://localhost:8080 (rebuilds on save)
npm run build    # static build in dist/
```

Click **Begin** (or **Continue** if you have a save) and the mouse is captured. Pick a graphics preset on the title screen. *Medium* is the default; use *Low* on laptops with integrated graphics.

## Controls

| Key | Action | Key | Action |
|---|---|---|---|
| WASD | Move / drive | Mouse | Look |
| Shift | Sprint / gallop | C | Sneak |
| Space | Jump / handbrake | V | Swap camera shoulder |
| RMB / LMB | Aim / shoot | R | Reload |
| E | Talk, interact, enter or leave a car, mount | H | Whistle for your horse / car horn |
| Q | Subdue (non-lethal) | X | Knife |
| F | Take a disguise from a body | G | Carry / drop body |
| Tab (hold) | Instinct: see people through walls | 1 | Painkillers |
| T (hold) | Pass time quickly (not while hunted) | J | Journal (story, jobs, bounties) |
| M | Map (click to set a waypoint) | N | Voices on / off |
| Esc / P | Pause | Enter | Skip a radio line |

## How it plays

### The story

The main story runs in three acts and is told through radio calls from your handler, Odette Laurent, and through face-to-face conversations with branching choices.

- **Act I, *Quiet County*.** Four contracts in the valley: a corrupt deputy, a rancher, a televangelist and a militia commander. When they're done, *Highway 9* sends you to a roadside diner to meet a nervous accountant. Whether you trust him or lean on him decides whether he survives the hit team that follows you.
- **Act II.** Four dossiers in Port Meridian, in any order:
  - *Black Tie*: a rooftop gala.
  - *Harbour Lights*: the docks.
  - *Precinct*: kill a dirty captain, or expose him for more money.
  - *Velvet*: a nightclub owner you can spare or condemn.
- **Act III, *Balance*.** Everything leads to a podium at Meridian Tower. Who you take alive there decides which ending you get.

Story choices are remembered and come back later. People you spared, threatened or exposed come up again in later conversations and in the epilogue.

### Missions come from people

There's no list of contracts handed to you. Work comes from three places:

- **People.** A yellow **!** marks someone with a job. Walk up and press E to talk; they explain the job and you accept or turn it down in the conversation.
  - The valley doctor needs a farm cleared.
  - A rancher has a rustling problem.
  - Rosie at the diner has a debt to collect.
  - A journalist wants a briefcase found.
- **Boards.** Wanted posters hang on boards at the sheriff's office, the city precinct and, for the underground, behind Club Velvet. Read a board and take a bounty. A target brought in alive pays 50% more. The boards refresh every day.
- **The road.** Muggings and other random encounters happen as you travel.

### The open world

- **The county streams.** The world is 6.9 × 4.8 km. Only the area around the player is built in full detail:
  - Terrain chunks change level of detail with distance.
  - City blocks swap between low-detail far meshes, near meshes and close-up props (lamps, trees, benches, colliders).
  - Distant chunks are built ahead of time and dropped again as you leave.
- **Cars.** Your sports car is parked at Drifter's Camp. You can break into parked cars or carjack moving ones, though anyone who sees you do it will call it in. Traffic follows the street grid and Highway 9 and stops for pedestrians. Running people over is murder. Police cruisers give chase when you're wanted.
- **Horses.** These are still the best way to cross the valley's open country.
- **People talk.** Every line is spoken aloud by the browser's speech synthesiser. Each character has a stable voice and pitch, the mouth moves while they speak, and speech fades with distance.
- **Systems.**
  - Disguises and restricted areas.
  - Enforcers who see through disguises faster than ordinary people.
  - Bodies that get found.
  - Heat that you lose by breaking line of sight.
  - A Hitman-style rating with bonuses for accidents and staying unseen. The best rank is *Ghost*.
  - Day/night, weather, hunting, shops and saving (localStorage).

## Tech

- three.js r187, bundled with esbuild. No game engine; every system is hand-written in `src/`.
- **World:**
  - The valley is a 1.8 km heightfield with flattened towns, carved roads, a river and a lake.
  - The rest of the county is procedural terrain and a city grid, streamed in 300 m chunks (`src/world/streaming.js`).
- **Story:** `src/story/` holds:
  - a mission graph with step builders (go to, talk, eliminate, collect, radio);
  - branching conversations with flags;
  - scripted "opportunities" for accidents;
  - daily seeded bounty boards.
- **Lighting:**
  - A physical sky, re-baked into a PMREM environment so ambient light follows the time of day.
  - A sun shadow map that follows the player.
  - Lit city windows at night.
- **Post:** bloom, ACES tone mapping, a colour grade, vignette, film grain and FXAA.
- **Characters:** skinned glTF people (Mixamo-rigged), a glTF horse, and procedural quadrupeds.
- **Vehicles:**
  - Procedural sedans, SUVs, vans, taxis and cruisers.
  - A Draco-compressed sports car.
  - An arcade bicycle-model handling and a chase camera.
- **Audio:** fully procedural WebAudio for ambience, gunshots, engine, horn and the score. Dialogue uses the Web Speech API.

## Credits

- PBR textures: [ambientCG](https://ambientcg.com) (CC0): Ground037, Ground104, Rock030, Bark015, Planks021, WoodSiding008, and a grass set.
- Character models from the three.js examples: *Xbot*, *Michelle* and *Soldier* (rigged and animated with Mixamo), and a Ready Player Me avatar.
- Horse from the three.js examples (from the ro.me project).
- Sports car: "Ferrari 458 Italia" by vicent091036, from the three.js examples, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Draco decoder from the three.js distribution (Apache 2.0).
- Fonts: Rye, IM Fell English and Oswald from Google Fonts (SIL Open Font License).
- Everything else (buildings, vehicles, terrain, audio, music) is generated in code.
