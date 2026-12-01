# Sunderstone

A voxel survival sandbox on a floating isle that sheds its own rim.

The coast crumbles a few blocks at a time and drops them into the void — and the
wraiths come up out of what fell. Pale spirits circle the gap, flare white
before they lunge, then go soft and dim to recover. Break one and it drops the
skyglass shard it swallowed. You mine, you build outward over the edge to reach
the drifting islets, and you learn to read the sky before the next wave.

![Sunderstone](screenshots/2-play.jpg)

## Play it

**Play it in your browser: <https://sendori.github.io/sunderstone/>**

Or run it locally from the repo root:

```sh
node serve.ts
# then open http://localhost:8080
```

No build step, no dependencies, no network requests in the game itself — it is
pure ES modules and WebGL, rendered from scratch. (Any static file server works,
e.g. `npx serve .`.)

## Screenshots

| Title | The isle | The crumble | Taken by the void |
| --- | --- | --- | --- |
| ![Title](screenshots/1-start.jpg) | ![Play](screenshots/2-play.jpg) | ![Crumble](screenshots/3-crumble.jpg) | ![End](screenshots/4-end.jpg) |

## What is in it

- **Voxel world from scratch** — chunked grid, greedy-ish face meshing, one
  texture atlas, sky gradient; no engine, no library.
- **The rim tide** — the isle's edge sheds blocks in waves; every block that
  falls feeds the tide.
- **Wraiths** — enemies that spawn from the fallen rim: circle, flare, lunge,
  recover. Kill them for skyglass shards.
- **Ten-stage progression** — the Deepening: each stage tightens the collapse,
  with a HUD readout and named stages (Black Tide, Collapse, …).
- **HP, stamina and HUD** — sprinting drains stamina, wraith strikes drain HP,
  all on a readable in-game HUD.
- **Screenshot mode** — `?shot=title|isle|crumble|fall&seed=7` stages a scene
  for deterministic captures (the gallery above was made this way).

## Repo layout

```
index.html + src/  the whole game: index.html and its ES modules
screenshots/   the staged JPEG gallery
serve.ts       a tiny static server for local play
main.ts        competition hand-in entrypoint (copies game/ + screenshots/,
               writes dossier.json) — kept for the record
shots.json     the screenshot manifest
```

## License

MIT — see [LICENSE](LICENSE).
