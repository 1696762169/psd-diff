"""Read PSD/PSB data without modifying or exporting the source file."""
from __future__ import annotations

import base64
import copy
import hashlib
import io
import json
import sys
from collections import Counter
from pathlib import Path

from psd_tools import PSDImage
from psd_tools.constants import Tag

MAX_SOURCE_BYTES = 256 * 1024 * 1024
MAX_PIXELS = 64_000_000
MAX_PREVIEW = 1800
MAX_LAYERS = 4096


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def image_hash(image):
    if image is None:
        return None
    h = hashlib.sha256()
    h.update(f"{image.mode}:{image.size}".encode())
    h.update(image.tobytes())
    return h.hexdigest()


def preview_png(image):
    if image is None:
        return None
    img = image.convert("RGBA")
    img.thumbnail((MAX_PREVIEW, MAX_PREVIEW))
    out = io.BytesIO()
    img.save(out, "PNG")
    return "data:image/png;base64," + base64.b64encode(out.getvalue()).decode("ascii")


def block_bytes(value):
    if isinstance(value, bytes):
        return value
    if hasattr(value, "tobytes"):
        return value.tobytes()
    return repr(value).encode("utf-8")


def layer_tags(layer):
    """Keep meaningful descriptors; remove only Photoshop's volatile layerTime."""
    out = {}
    for key, block in layer.tagged_blocks.items():
        name = key.value if hasattr(key, "value") else key
        name = name.decode("ascii", "replace") if isinstance(name, bytes) else str(name)
        if name in ("lyid", "luni"):
            continue
        if name == "shmd":
            items = []
            for item in block.data:
                data = getattr(item, "data", None)
                if getattr(item, "key", None) == b"cust" and hasattr(data, "keys") and b"layerTime" in data.keys():
                    item = copy.deepcopy(item)
                    del item.data[b"layerTime"]
                    if not list(item.data.keys()):
                        continue
                items.append(digest(block_bytes(item)))
            if items:
                out[name] = items
        else:
            out[name] = digest(block_bytes(block.data))
    return out


def inspect(path: Path):
    if path.stat().st_size > MAX_SOURCE_BYTES:
        raise ValueError("文件超过 256 MiB 的安全分析上限。")
    archive = PSDImage.open(path)
    if archive.width * archive.height > MAX_PIXELS:
        raise ValueError("画布超过 6400 万像素的安全分析上限。")
    all_layers = list(archive.descendants())
    if len(all_layers) > MAX_LAYERS:
        raise ValueError("图层超过安全分析上限。")
    ids = Counter(l.layer_id for l in all_layers if l.layer_id >= 0)
    layers = []
    warnings = []
    def walk(group, prefix="", depth=0):
        siblings = Counter()
        entries = []
        for index, layer in enumerate(group):
            siblings[layer.name] += 1
            entries.append((index, layer, siblings[layer.name]))
        # psd-tools iterates bottom-to-top; Photoshop's Layers panel is top-to-bottom.
        # Reverse each group separately, retaining the stable stacking index and IDs.
        for index, layer, occurrence in reversed(entries):
            label = f"{prefix}/{layer.name}" if prefix else layer.name
            fallback = f"{label}#{occurrence}"
            key = f"id:{layer.layer_id}" if layer.layer_id >= 0 and ids[layer.layer_id] == 1 else f"path:{fallback}"
            if layer.width * layer.height > MAX_PIXELS:
                raise ValueError(f"图层超过像素分析上限：{label}")
            pixels = None
            mask_hash = None
            complete = True
            try:
                if layer.has_pixels():
                    pixels = image_hash(layer.topil())
                if layer.has_mask():
                    mask_hash = image_hash(layer.mask.topil())
            except Exception as exc:
                warnings.append(f"{label}: 像素或蒙版无法读取（{type(exc).__name__}）")
                complete = False
            try:
                tags = layer_tags(layer)
            except Exception as exc:
                warnings.append(f"{label}: 高级属性无法完整读取（{type(exc).__name__}）")
                tags = None
                complete = False
            layers.append({
                "key": key, "name": layer.name, "path": label, "kind": layer.kind,
                "parent": prefix, "order": index, "depth": depth, "bounds": list(layer.bbox),
                "visible": bool(layer.visible), "opacity": int(layer.opacity),
                "fillOpacity": int(getattr(layer, "fill_opacity", 255)),
                "blend": getattr(layer.blend_mode, "name", str(layer.blend_mode)),
                "clipping": bool(getattr(layer, "clipping", False)),
                "pixelHash": pixels, "maskHash": mask_hash, "tags": tags,
                "complete": complete,
            })
            if layer.is_group():
                walk(layer, fallback, depth + 1)
    walk(archive)
    composite = archive.topil()
    if composite is None:
        warnings.append("该 PSD 未保存合成预览，扩展不会重建可能不准确的 Photoshop 合成。")
    with path.open("rb") as stream:
        full_hash = hashlib.file_digest(stream, "sha256").hexdigest()
    return {
        "width": archive.width, "height": archive.height, "depth": archive.depth,
        "mode": getattr(archive.color_mode, "name", str(archive.color_mode)),
        "fileHash": full_hash, "compositeHash": image_hash(composite),
        "preview": preview_png(composite), "layers": layers, "warnings": warnings,
    }


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: inspect_psd.py <PSD/PSB>")
    sys.stdout.reconfigure(encoding="utf-8")
    print(json.dumps(inspect(Path(sys.argv[1])), ensure_ascii=False, separators=(",", ":")))
