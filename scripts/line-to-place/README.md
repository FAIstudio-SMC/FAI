# Line House — asset build

`build_house.py` builds the Line House (an original, unbuilt concept by FAI Studio) in Blender and writes the
assets used by the `/lab/line-to-place` prototype. One model serves every state: the drawing, the plan, the white
model and the materials are all drawn by three.js from the same GLB.

Requires Blender 4.5 LTS (a portable copy is enough). Cycles runs on the CPU.

```sh
# Web assets: GLB (two UV sets), baked lightmaps and house-meta.json
blender -b --factory-startup -P scripts/line-to-place/build_house.py -- \
  --tex public/lab/line-to-place/textures --out <dir> --glb --bake --lm 2048 --bake-samples 128

# Still render (writes render-<camera>.png). Use a separate --out: every run rewrites house-meta.json.
blender -b --factory-startup -P scripts/line-to-place/build_house.py -- \
  --tex public/lab/line-to-place/textures --out <other dir> --render place --res 2400x1500 --samples 128
```

The lightmaps are 16-bit PNGs. They are converted to 8-bit WebP before being copied to
`public/lab/line-to-place/` with `house.glb` and `house-meta.json`.

## Finale photograph

`render_finale.py` renders the motion study's last view as a photograph (writes `<name>.png`). It runs after
`build_house.py` in the same session and reads the `place` shot from `LineToPlaceMotion.tsx`, so the camera
matches the live frame. That shot fits the house to the viewport, so render at the aspect of the viewport it will
replace (16:10 below). The sun is the baked one, so every shadow on the building matches.

```sh
# Once: the CC0 plant and object scans (about 90 MB, kept out of git in assets/).
python scripts/line-to-place/fetch_assets.py

# Art-direction preview (about 4 min on a 4-thread CPU). Raise --res and --samples for a final.
blender -b --factory-startup -P scripts/line-to-place/build_house.py \
  -P scripts/line-to-place/render_finale.py -- \
  --tex public/lab/line-to-place/textures --out <dir> --res 960x600 --samples 48 --name finale-preview
```

### The web finale

The motion study ends by developing this photograph over the live model. Every screen sees the house
from the same station (the 16:10 camera; other aspects are framed by the field of view and a lens shift),
so one overscan render serves them all: `--window` is the part of the image plane it covers (tangents of
the view, x0,x1,y0,y1), `--depth` adds a log-scale distance pass that orders the photograph's arrival,
and `--vignette 1` leaves out the vignette node, as the image is cut to many frames. `finale_web.mjs` then writes
the files the page loads (`public/lab/line-to-place/finale/`: the photograph, a narrower copy for
portrait screens, the depth and `photo.json`).

```sh
# About 55 min on a 4-thread CPU.
blender -b --factory-startup -P scripts/line-to-place/build_house.py \
  -P scripts/line-to-place/render_finale.py -- \
  --tex public/lab/line-to-place/textures --out <dir> --res 3120x2121 --samples 48 --name finale \
  --fit-aspect 1.6 --window -1.2,1.2,-0.8,0.83 --depth 1 --vignette 1
node scripts/line-to-place/finale_web.mjs <dir>
```

If the house or the `place` shot changes, render again. (The page moves the live camera to the station in
`photo.json`, and shows the photograph only while the camera looks the way it does.)

## Materials (CC0)

| File | Source |
| --- | --- |
| `travertine_*` | [ambientCG Travertine009](https://ambientcg.com/view?id=Travertine009) |
| `boucle_*` | [ambientCG Fabric045](https://ambientcg.com/view?id=Fabric045) |
| `wool_*` | [ambientCG Carpet016](https://ambientcg.com/view?id=Carpet016) |
| `walnut_*` | [Poly Haven Black Walnut Veneer 02](https://polyhaven.com/a/black_walnut_veneer_02) |
| `gravel_*` | [Poly Haven Gravel Floor](https://polyhaven.com/a/gravel_floor) |

The sky is Blender's procedural Nishita sky; no HDRI photographs are used. The furniture is illustrative. In the
finale, the grove olives, the clipped shrubs, the feather grass and the objects are procedural; the other plants, the
stone and the fruit are CC0 scans from [Poly Haven](https://polyhaven.com/models), listed in `fetch_assets.py`.
