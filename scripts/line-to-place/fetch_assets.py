"""
Line House: download the CC0 plant and object scans used by render_finale.py.

  python scripts/line-to-place/fetch_assets.py [--res 1k] [--out scripts/line-to-place/assets]

Any Python 3 will do (Blender's bundled one included). Files already present are
kept. Besides each glTF, the separate alpha maps (and dried colour maps) are
fetched. Every asset is from Poly Haven and is CC0 (https://polyhaven.com/license);
the downloads stay out of git (assets/.gitignore).
"""

import json
import os
import sys
import urllib.request

ASSETS = {
    "island_tree_02": "the old trees at the end of the roof",
    "grass_medium_02": "fine grass, dried to straw in the render",
    "grass_medium_01": "denser grass tufts",
    "wild_rooibos_bush": "fine dry shrubs of the garden",
    "searsia_lucida": "loose shrubs at the garden's edge",
    "othonna_cerarioides": "columnar shrubs: the garden's few verticals",
    "namaqualand_boulder_05": "the flat stone in the foreground bed",
    "flower_heliophila": "small white wildflowers through the grass",
    "food_pomegranate_01": "fruit on the dining table",
}
HEADERS = {"User-Agent": "line-house-assets/1.0"}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=180) as r:
        return r.read()


def main():
    args = sys.argv[1:]
    res = args[args.index("--res") + 1] if "--res" in args else "1k"
    out = os.path.abspath(args[args.index("--out") + 1] if "--out" in args
                          else os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets"))
    for aid in ASSETS:
        files = json.loads(get(f"https://api.polyhaven.com/files/{aid}"))
        g = files["gltf"][res]["gltf"]
        root = os.path.join(out, aid)
        todo = [(os.path.basename(g["url"]), g["url"])] + [(p, f["url"]) for p, f in g.get("include", {}).items()]
        # The glTF's JPEG colour maps carry no alpha: the cut-outs come as maps of
        # their own. Plants also have a dried colour map, used for the grasses.
        for key, maps in files.items():
            if key.lower() == "alpha" or key.endswith("_alpha") or key == "dry_diff":
                url = maps[res]["jpg"]["url"]
                todo.append(("textures/" + os.path.basename(url), url))
        for rel, url in todo:
            dst = os.path.normpath(os.path.join(root, rel))
            if not dst.startswith(root + os.sep):  # a listed path must stay inside the asset's folder
                raise ValueError(f"{aid}: unexpected path {rel!r}")
            if os.path.exists(dst):
                continue
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            with open(dst, "wb") as fh:
                fh.write(get(url))
        print(f"{aid}: {len(todo)} files")


if __name__ == "__main__":
    main()
