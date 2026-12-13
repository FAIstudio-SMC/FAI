# Palette to Room — still life I

Source for the prototype at `/lab/palette-to-room`: one Cycles still life, its masks, and three renders
of the velvet crop for the touch study.

## Build

Blender 4.5 (headless, CPU Cycles). The soft pieces are cloth simulations; `--save` keeps the settled
scene so later renders skip them.

```sh
B=blender   # path to Blender 4.5
S=scripts/palette-to-room
# Build, settle and preview (≈1 min + render)
$B -b --factory-startup -P $S/build_still_life.py -- --tex $S/textures --out out --res 960x600 --samples 24 --name preview --save out/still.blend
# The plate and its masks (wall, velvet) — 2560×1600, 64 spp: ≈20 min on a 2-core laptop
$B -b --factory-startup -P $S/build_still_life.py -- --tex $S/textures --out out --res 2560x1600 --samples 64 --name still-life --passes 1 --load out/still.blend
node $S/make_web_assets.mjs plate out          # prints the velvet crop and the --region below
# The velvet brushed with / against the pile, rendered for its crop only
$B -b --factory-startup -P $S/build_still_life.py -- --tex $S/textures --out out --res 2560x1600 --samples 64 --name velvet-light --variant light --region <x0,x1,y0,y1> --load out/still.blend
$B -b --factory-startup -P $S/build_still_life.py -- --tex $S/textures --out out --res 2560x1600 --samples 64 --name velvet-dark --variant dark --region <x0,x1,y0,y1> --load out/still.blend
node $S/make_web_assets.mjs velvet out <x> <y> <w> <h>
```

Then set `VELVET` in `src/components/experiences/palette-to-room/palette-to-room-content.ts` to the crop
the last step prints.

## Concept previews (art direction only)

`concept_previews.py` builds blockout scenes in the same materials for approval posters: `felt`, the
velvet pouring from a niche to the lounge chair, and `palette`, the material palette before the room.
They are not production assets. At 1280×800 with 24 spp, each takes about 4 minutes:

```sh
$B -b --factory-startup -P $S/concept_previews.py -- --concept felt --tex $S/textures --out out --res 1280x800 --samples 24 --exposure -0.75
```

The typeset posters are in `docs/evidence/v2/palette-to-room/concepts/`.

## Forms

All geometry is modelled in the script. The turned walnut side table and the oval travertine plinth are
after FAI pieces (see `src/assets/originals`); they are studies, not catalogue products.

## Textures (CC0)

| Folder | Source | Used for |
| --- | --- | --- |
| `velour_velvet` | [Poly Haven](https://polyhaven.com/a/velour_velvet) | velvet (recoloured olive) |
| `wool_boucle` | [Poly Haven](https://polyhaven.com/a/wool_boucle) | bouclé fibre normal (loops are procedural) |
| `brown_leather` | [Poly Haven](https://polyhaven.com/a/brown_leather) | leather (recoloured cognac) |
| `black_walnut_veneer_02` | [Poly Haven](https://polyhaven.com/a/black_walnut_veneer_02) | walnut (deepened) |
| `clay_plaster` | [Poly Haven](https://polyhaven.com/a/clay_plaster) | plaster tooth (normal only) |
| `travertine009` | [ambientCG](https://ambientcg.com/view?id=Travertine009) | travertine |
| `rough_linen` | [Poly Haven](https://polyhaven.com/a/rough_linen) | not used yet (kept for a linen element) |
