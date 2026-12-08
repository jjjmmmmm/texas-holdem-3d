"""Fetch the project-pinned resolutions of the CC0 source assets."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
from urllib.request import Request, urlopen

LIBRARY = Path(__file__).resolve().parent / "library"
API = "https://api.polyhaven.com/files/"


def get(url):
    request = Request(url, headers={"User-Agent": "Late-Lamp-Tavern/1.0 (local 3D scene build)"})
    with urlopen(request, timeout=45) as response:
        return response.read()


def fetch_texture(name):
    maps = json.loads(get(API + name))
    for channel in ("Diffuse", "nor_gl", "Rough"):
        files = maps[channel]
        quality = files.get("2k") or files["1k"]
        resource = quality.get("jpg") or quality["png"]
        target = LIBRARY / f"{name}-{channel}.{resource['url'].split('.')[-1]}"
        if not target.exists():
            target.write_bytes(get(resource["url"]))
        print(target.name)


def fetch_model(name):
    files = json.loads(get(API + name))
    source = files["gltf"]["1k"]["gltf"]
    directory = LIBRARY / name
    directory.mkdir(exist_ok=True)
    for filename, resource in source["include"].items():
        target = directory / filename
        target.parent.mkdir(parents=True, exist_ok=True)
        if not target.exists():
            target.write_bytes(get(resource["url"]))
    if not (directory / f"{name}.gltf").exists():
        (directory / f"{name}.gltf").write_bytes(get(source["url"]))
    print(name)


if __name__ == "__main__":
    LIBRARY.mkdir(exist_ok=True)
    with ThreadPoolExecutor(max_workers=5) as pool:
        list(pool.map(fetch_texture, ["factory_brick", "smoked_walnut_veneer", "brown_leather", "terrazzo_tiles"]))
        list(pool.map(fetch_model, ["sofa_02", "mid_century_lounge_chair", "potted_plant_04"]))
