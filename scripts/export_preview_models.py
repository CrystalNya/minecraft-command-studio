"""Extract state rules and single-layer sprites from official client JARs."""

import argparse
import json
from pathlib import Path
from zipfile import ZipFile


ITEM_ROOT = "assets/minecraft/items/"
MODEL_ROOT = "assets/minecraft/models/"
STATE_PROPERTIES = {
    "block_state", "broken", "bundle/has_selected_item", "charge_type",
    "compass", "crossbow/pull", "display_context", "fishing_rod/cast",
    "local_time", "time", "use_cycle", "use_duration", "using_item",
}


def walk(node):
    yield node
    for field in ("on_true", "on_false", "fallback"):
        if field in node:
            yield from walk(node[field])
    for entry in node.get("cases", []) + node.get("entries", []):
        yield from walk(entry["model"])
    for child in node.get("models", []):
        yield from walk(child)


def load_version(jar):
    with ZipFile(jar) as archive:
        files = set(archive.namelist())

        def read(path):
            return json.loads(archive.read(path))

        def sprite_layers(model):
            textures = {}
            for _ in range(32):
                if ":" not in model:
                    model = "minecraft:" + model
                if not model.startswith("minecraft:"):
                    return None
                key = model.removeprefix("minecraft:")
                if key in ("item/generated", "builtin/generated"):
                    break
                path = MODEL_ROOT + key + ".json"
                if path not in files:
                    return None
                document = read(path)
                if "elements" in document:
                    return None
                for layer, texture in document.get("textures", {}).items():
                    if layer.startswith("layer") and layer not in textures:
                        textures[layer] = texture
                model = document.get("parent", "")
            else:
                return None
            if set(textures) != {"layer0"}:
                return None
            sprite = textures["layer0"]
            if ":" not in sprite:
                sprite = "minecraft:" + sprite
            if sprite.startswith("minecraft:") and (
                "assets/minecraft/textures/" + sprite.removeprefix("minecraft:") + ".png" in files
            ):
                return sprite
            return None

        trees, sprites = {}, {}
        for path in sorted(files):
            if not path.startswith(ITEM_ROOT) or not path.endswith(".json"):
                continue
            tree = read(path)["model"]
            nodes = list(walk(tree))
            if not any(node.get("property", "").removeprefix("minecraft:") in STATE_PROPERTIES for node in nodes):
                continue
            trees["minecraft:" + path[len(ITEM_ROOT):-5]] = tree
            for node in nodes:
                model = node.get("model")
                if node.get("type") != "minecraft:model" or model in sprites:
                    continue
                sprite = sprite_layers(model)
                if sprite:
                    sprites[model] = sprite
        return {"trees": trees, "sprites": sprites}


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("client26_2", type=Path)
parser.add_argument("client26_3", type=Path)
parser.add_argument(
    "--output", type=Path,
    default=Path(__file__).resolve().parents[1] / "src" / "vanilla-item-states.mjs",
)
if __name__ == "__main__":
    args = parser.parse_args()
    data = {"26.2": load_version(args.client26_2), "26.3": load_version(args.client26_3)}
    args.output.write_text(
        "// Generated from Mojang client item definitions and model references.\n"
        "export default " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8", newline="\n",
    )
