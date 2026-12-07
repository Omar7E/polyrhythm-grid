# GeoQuest

A geography game site covering 250 countries and territories, with 16 game modes, a daily challenge, global leaderboards, an atlas and flashcards.

Live: https://geoquest-world-atlas-6wjp.netlify.app

## What's in it
- **Map games:** Pinpoint (Seterra-style), Spotlight, World Sweep (Sporcle-style), Pin Drop (GeoGuessr/OpenGuessr-style distance scoring).
- **Flags:** Flag Frenzy, Spot the Flag, Flag Reveal (Flagle-style).
- **Capitals:** both directions.
- **Shapes:** Silhouette (Worldle-style, with distance, direction and proximity hints) and Outlines.
- **Puzzles:** Hot & Cold (Globle-style), Border Hop (Travle-style).
- **Facts:** Neighbours, Higher or Lower, and Fact Frenzy (currencies, languages, driving side, dialling codes, domains and more).
- **Formats:** every mode can be filtered by region and by countries, territories or both, and played as Classic, 90-second Time Attack or 3-life Survival.
- **Daily challenge:** five puzzles a day, checked on the server, with share text, stats and a daily leaderboard.
- **Atlas:** a zoomable map or a spinning globe, with a fact page for each country.
- **Learn:** flashcards with spaced repetition (Leitner boxes).
- **Progress:** XP and levels, 26 achievements, streaks, a knowledge heat-map and "challenge a friend" links.

## Stack
- React, TypeScript and Vite, with maps drawn using d3-geo and TopoJSON.
- Netlify Functions (`netlify/functions/api.mts`) and Netlify Database (Postgres, see the migrations in `netlify/database/migrations`).
- Anonymous players get a token automatically; only its hash is stored on the server.

## Data
- Natural Earth 50m via world-atlas, with overseas territories split off by `scripts/build-data.mjs`.
- REST Countries v3.1 (vendored).
- flag-icons.

`npm run data` (or `node scripts/build-data.mjs`) regenerates `shared/countries.json`, `public/world.json` and `public/flags`.

## Develop
```
npm install
npm run dev        # frontend only (the server-backed features show as offline)
npx netlify dev    # frontend and API
npm run build
```
