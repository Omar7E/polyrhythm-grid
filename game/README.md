# Pale Ledger

An open-world stealth-assassination game that runs in the browser. It's set in a fictional 1899 frontier valley.

You're a contract killer working one continuous valley: a frontier town, a cattle ranch, a lakeside chapel and an outlaw camp, with forest, river and mountains in between. Every target keeps a daily routine. You can learn it, get in under a disguise, set up an "accident", and ride out before anyone works out what happened. Or you can go in loud and have the law chase you across the map.

![Title](docs/title.jpg)
![Deadwater at golden hour](docs/street.jpg)
![Riding out](docs/ride.jpg)

## Play

```bash
cd game
npm install
npm run dev      # builds and serves on http://localhost:8080 (rebuilds on save)
npm run build    # static build in dist/
```

Click **Ride Out** and the mouse is captured. Pick a graphics preset on the title screen. *Medium* is the default; use *Low* on laptops with integrated graphics.

## Controls

| Key | Action | Key | Action |
|---|---|---|---|
| WASD | Move | Mouse | Look |
| Shift | Sprint / gallop | C | Sneak |
| Space | Jump | V | Swap camera shoulder |
| RMB / LMB | Aim / shoot | R | Reload |
| E | Interact, mount, hide body | H | Whistle for your horse |
| Q | Subdue (non-lethal) | X | Knife |
| F | Take a disguise from a body | G | Carry / drop body |
| Tab (hold) | Instinct: see people through walls | 1 | Drink tonic |
| T (hold) | Pass time quickly (not while hunted) | J | Ledger (contracts) |
| M | Map (click to set a waypoint) | Esc / P | Pause |

## How it plays

- **Contracts.** Four targets live in four different places on the same map. Each has an accident you can set up: poison the deputy's coffee, rig the hayloft pulley over the rancher, loosen the chapel bell yoke, or put a slow fuse on the outlaws' dynamite. The Ledger has the intel you need to find each one.
- **Disguises and trespassing.** Some areas are off-limits to anyone who isn't dressed for them: the sheriff's yard, the ranch homestead, the bell tower, Blackrock Camp. Enforcers see through a disguise faster than ordinary people do. Eye icons over heads fill up as someone grows suspicious.
- **Bodies.** Unconscious and dead bodies get found and reported. Carry them and hide them in woodpiles, outhouses and hay.
- **Heat.** Gunfire, murder in plain sight and being recognised all draw the law (or the gang). Break line of sight and stay out of view until the trail goes cold.
- **Rating.** You're paid when you leave the area, with bonuses for accidents and for staying unseen. The best rank is *Ghost of the Valley*.
- **Open world.** There's a day/night cycle with townsfolk on schedules, plus weather (rain, storms, lightning), deer to hunt for pelts, cattle, birds, shops (ammo, tonics, poison), and a camp where you can rest and save. Progress saves to localStorage.

## Tech

- three.js r187, bundled with esbuild. No game engine; every system is hand-written in `src/`.
- **Terrain:** a 1.8 km heightfield with flattened towns, carved roads, a river and a lake. Four splatted PBR layers (grass, meadow, dirt, rock) are blended with noise, plus snow line, wetness and macro variation.
- **Lighting:** a physical sky with clouds. It's re-baked into a PMREM environment every 1.5 s, so ambient light follows the time of day. A texel-snapped sun/moon shadow map follows the player.
- **Post:** bloom, ACES tone mapping, split-tone colour grade, vignette, film grain, chromatic aberration and FXAA. Instinct mode and damage feed into the grade.
- **Vegetation:** instanced pines and cottonwoods with wind sway, rocks and sagebrush, and a grass field that streams around the player.
- **Characters:** procedural rigged humanoids and quadrupeds (horse, deer, cow) with blended poses and gaits.
- **Audio:** fully procedural WebAudio. Wind, rain, river, insects, birds, convolution-reverb gunshots, a plucked-guitar score and tension drums.

## Credits

- PBR textures: [ambientCG](https://ambientcg.com) (CC0): Ground037, Ground104, Rock030, Bark015, Planks021, WoodSiding008, and a grass set.
- Fonts: Rye, IM Fell English and Oswald from Google Fonts (SIL Open Font License).
- Everything else (models, animation, audio, music) is generated procedurally in code.
