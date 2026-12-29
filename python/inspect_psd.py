"""Read PSD/PSB data without modifying or exporting the source file."""
from __future__ import annotations

import base64
import copy
import hashlib
import io
import json
import math
import sys
import uuid
from collections import Counter
from pathlib import Path

from psd_tools import PSDImage
from psd_tools.constants import Tag, Resource
from PIL import Image, ImageChops, ImageFilter, ImageCms
import numpy as np
from xml.etree import ElementTree as ET
from psd_tools.psd.vector import Subpath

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


def vector_masks(layer, width, height):
    result = {}
    for tag in (Tag.VECTOR_MASK_SETTING1, Tag.VECTOR_MASK_SETTING2):
        if tag not in layer.tagged_blocks:
            continue
        mask = layer.tagged_blocks[tag].data
        records = []
        for record in mask.path or []:
            if isinstance(record, Subpath):
                points = []
                for knot in record:
                    coords = []
                    for y, x in (knot.preceding, knot.anchor, knot.leaving):
                        coords.extend((x * width, y * height))
                    points.append({"selector": int(knot.selector.value), "coords": coords})
                # Preserve all stored subpath properties, including undocumented flags.
                records.append({"selector": int(record.selector.value), "header": record.tobytes()[:24].hex(), "points": points})
            else:
                records.append({"selector": int(record.selector.value), "data": record.tobytes().hex()})
        result[tag.value.decode("ascii")] = {"version": mask.version, "flags": mask.flags, "records": records}
    return result


def layer_tags(layer):
    """Keep meaningful descriptors; remove only Photoshop's volatile layerTime."""
    out = {}
    for key, block in layer.tagged_blocks.items():
        name = key.value if hasattr(key, "value") else key
        name = name.decode("ascii", "replace") if isinstance(name, bytes) else str(name)
        if name in ("lyid", "luni", "vmsk", "vsms"):
            continue
        if name in ("lsct", "lsdk") and getattr(block.data, "kind", None) in (1, 2):
            data=copy.deepcopy(block.data)
            # OPEN_FOLDER vs CLOSED_FOLDER is only Photoshop's disclosure state.
            data.kind=type(data.kind)(1)
            out[name]=digest(block_bytes(data))
        elif name == "shmd":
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


def crop_saved_artboard(archive, board, composite):
    """Crop an existing composite only when it unambiguously represents this board."""
    if composite is None or not board.visible or board.parent is not archive:
        return None
    if composite.size != (archive.width, archive.height):
        return None
    x1,y1,x2,y2=board.bbox
    if not (0 <= x1 < x2 <= archive.width and 0 <= y1 < y2 <= archive.height):
        return None
    for other in archive:
        if other is board or not other.visible:
            continue
        if other.kind != "artboard":
            return None
        a,b,c,d=other.bbox
        if min(c,x2)>max(a,x1) and min(d,y2)>max(b,y1):
            return None
    return composite.crop(board.bbox)


def inspect_metadata(archive, layers, objects, warnings):
    result={}
    def put(key,label,value,display=None):
        result[key]={"label":label,"value":value,"display":str(display if display is not None else value)}
    put("canvas","画布尺寸",[archive.width,archive.height],f"{archive.width} × {archive.height}")
    put("mode","色彩模式",archive.color_mode.name)
    put("depth","位深",archive.depth,f"{archive.depth} bit")
    def resource(tag):
        block=archive.image_resources.get(tag)
        return block.data if block is not None else None
    try:
        info=resource(Resource.RESOLUTION_INFO)
        if info is not None:
            v=[info.horizontal/65536,info.vertical/65536,info.horizontal_unit,info.vertical_unit,info.width_unit,info.height_unit]
            put("dpi","分辨率",v,f"{v[0]:g} × {v[1]:g} DPI")
        profile=resource(Resource.ICC_PROFILE)
        if profile:
            data=block_bytes(profile); h=digest(data)
            try:name=ImageCms.getProfileDescription(ImageCms.ImageCmsProfile(io.BytesIO(data))).strip()
            except Exception:name="ICC 配置"
            put("icc","ICC 色彩配置",h,f"{name} · {h[:8]}")
        guides=resource(Resource.GRID_AND_GUIDES_INFO)
        if guides is not None:
            grid=[guides.horizontal,guides.vertical]
            if any(grid):put("grid","网格间距",grid,f"{grid[0]/32:g} × {grid[1]/32:g} px")
            g=sorted((int(p),int(d)) for p,d in guides.data)
            if g:
                description="、".join(f"{'纵' if d==0 else '横'} {p/32:g}px" for p,d in g[:12])
                if len(g)>12:description+=f"…（共 {len(g)} 条）"
                put("guides","参考线",g,description)
        slices=resource(Resource.SLICES)
        if slices is not None:
            if slices.version==6:
                # Automatically generated origin=0 slices follow document geometry.
                items=[item for item in slices.data.items if item.origin!=0]
                if items:
                    values=[{"origin":item.origin,"name":item.name,"bbox":list(item.bbox),"hash":digest(item.tobytes())} for item in items]
                    put("slices","自定义切片",values,"、".join(f"{x['name'] or '未命名'} {x['bbox']}" for x in values[:8])+ (f"…（{len(values)} 项）" if len(values)>8 else ""))
            else:
                data=block_bytes(slices);h=digest(data)
                put("slices","切片设置",h,f"切片描述 · {h[:8]}")
        copyright_flag=resource(Resource.COPYRIGHT_FLAG)
        if copyright_flag is not None:
            value=bool(getattr(copyright_flag,"value",copyright_flag))
            put("copyrightFlag","版权标记",value,"已标记" if value else "未标记")
    except Exception as exc:
        warnings.append("部分文档元数据无法读取："+type(exc).__name__)
    xml=resource(Resource.XMP_METADATA)
    if xml:
        try:
            root=ET.fromstring(block_bytes(xml).strip(b"\x00"))
            dc="http://purl.org/dc/elements/1.1/"
            rights="http://ns.adobe.com/xap/1.0/rights/"
            fields=[(dc,"title","标题"),(dc,"creator","作者"),(dc,"description","说明"),(dc,"rights","版权"),(dc,"subject","关键词"),(rights,"UsageTerms","使用条款"),(rights,"WebStatement","版权网址")]
            for ns,name,label in fields:
                key=f"{{{ns}}}{name}"
                vals=[]
                for node in root.iter():
                    if key in node.attrib:vals.append(node.attrib[key].strip())
                    if node.tag==key:
                        texts=[v.strip() for v in node.itertext() if v.strip()]
                        vals.extend(texts)
                vals=list(dict.fromkeys(v for v in vals if v))
                if name=="subject":vals.sort()
                if vals:put("xmp:"+name,label,vals,"；".join(vals))
        except (ET.ParseError,ValueError,TypeError) as exc:
            warnings.append("XMP 元数据无法读取："+type(exc).__name__)
    # Artboards intrinsically have their own origin and dimensions.
    for l in layers:
        if l["kind"]=="artboard":
            x,y,r,b=l["bounds"]
            put("board:"+l["key"],"画板 "+l["name"],[l["name"],x,y,r-x,b-y],f"{l['name']} · ({x}, {y}) · {r-x} × {b-y}")
        obj=objects.get(l["key"])
        if obj is None:continue
        meta=obj.tagged_blocks.get(Tag.METADATA_SETTING)
        if meta is None:continue
        for item in meta.data:
            if item.key!=b"extn":continue
            try:
                data=item.data[b"generatorSettings"][b"exportAs"][b"exportOption"]
                text=getattr(data,"value",data)
                if isinstance(text,str):
                    options=json.loads(text.rstrip("\x00"))
                    if isinstance(options,dict):
                        opts={k:options[k] for k in sorted(options) if k not in ("layerTime","timestamp","instanceId","documentId")}
                        if opts:put("export:"+l["key"],"导出设置 · "+l["name"],opts,", ".join(f"{k}: {v}" for k,v in opts.items()))
            except (KeyError,TypeError,ValueError,AttributeError):
                continue
    return result


def inspect(path: Path, with_previews=True):
    if path.stat().st_size > MAX_SOURCE_BYTES:
        raise ValueError("文件超过 256 MiB 的安全分析上限。")
    archive = PSDImage.open(path)
    if archive.width * archive.height > MAX_PIXELS:
        raise ValueError("画布超过 6400 万像素的安全分析上限。")
    all_layers = list(archive.descendants())
    board_objects = {}
    layer_objects = {}
    if len(all_layers) > MAX_LAYERS:
        raise ValueError("图层超过安全分析上限。")
    ids = Counter(l.layer_id for l in all_layers if l.layer_id >= 0)
    layers = []
    warnings = []
    bounds_cache = {}
    def display_bounds(layer):
        key=id(layer)
        if key in bounds_cache:
            return bounds_cache[key]
        if layer.kind == "group":
            # The library's group bbox excludes invisible descendants; a size displayed
            # in a diff must not change simply because the group is shown or hidden.
            boxes = [display_bounds(child) for child in layer]
            boxes = [b for b in boxes if b[2] > b[0] and b[3] > b[1]]
            bounds = (min(b[0] for b in boxes), min(b[1] for b in boxes),
                      max(b[2] for b in boxes), max(b[3] for b in boxes)) if boxes else (0, 0, 0, 0)
        else:
            bounds=tuple(layer.bbox)
        bounds_cache[key]=bounds
        return bounds
    def walk(group, prefix="", depth=0, artboard=None):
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
                vectors = vector_masks(layer, archive.width, archive.height)
                tags = layer_tags(layer)
            except Exception as exc:
                warnings.append(f"{label}: 高级属性无法完整读取（{type(exc).__name__}）")
                tags = None
                vectors = None
                complete = False
            board_key=key if layer.kind=="artboard" else artboard
            if layer.kind=="artboard":board_objects[key]=layer
            layer_objects[key]=layer
            layers.append({
                "key": key, "name": layer.name, "path": label, "kind": layer.kind,
                "parent": prefix, "order": index, "depth": depth, "artboard": board_key, "bounds": list(display_bounds(layer)),
                "visible": bool(layer.visible), "opacity": int(layer.opacity),
                "fillOpacity": int(getattr(layer, "fill_opacity", 255)),
                "blend": getattr(layer.blend_mode, "name", str(layer.blend_mode)),
                "clipping": bool(getattr(layer, "clipping", False)),
                "pixelHash": pixels, "maskHash": mask_hash, "vectorMask": vectors, "tags": tags,
                "complete": complete,
            })
            if layer.is_group():
                walk(layer, fallback, depth + 1, board_key)
    walk(archive)
    composite = archive.topil()
    artboard_crops={}
    remaining=6*1024*1024
    for key,board in (board_objects.items() if with_previews else []):
        if len(artboard_crops)>=8 or remaining<=0:break
        crop=crop_saved_artboard(archive, board, composite)
        if crop is None:continue
        preview=preview_png(crop)
        if preview and len(preview)<=remaining:
            artboard_crops[key]={"key":key,"width":crop.width,"height":crop.height,"preview":preview,"source":"saved-composite"}
            remaining-=len(preview)
    if composite is None:
        warnings.append("该 PSD 未保存合成预览，扩展不会重建可能不准确的 Photoshop 合成。")
    with path.open("rb") as stream:
        full_hash = hashlib.file_digest(stream, "sha256").hexdigest()
    return {
        "width": archive.width, "height": archive.height, "depth": archive.depth,
        "mode": getattr(archive.color_mode, "name", str(archive.color_mode)),
        "fileHash": full_hash, "compositeHash": image_hash(composite),
        "preview": preview_png(composite) if with_previews else None, "layers": layers, "warnings": warnings,
        "artboards": [{"key":l["key"],"name":l["name"],"bounds":l["bounds"]} for l in layers if l["kind"]=="artboard"],
        "artboardCrops": artboard_crops,
        "metadata": inspect_metadata(archive,layers,layer_objects,warnings),
    }


def open_warm_archive(path):
    if isinstance(path, PSDImage):
        return path
    if path.stat().st_size > MAX_SOURCE_BYTES:
        raise ValueError("PSD too large")
    archive = PSDImage.open(path)
    if archive.width * archive.height > MAX_PIXELS:
        raise ValueError("PSD canvas too large")
    return archive


def inspect_artboard(path, board_key: str, raw=False, saved_composite=None):
    archive = open_warm_archive(path)
    all_layers=list(archive.descendants())
    if len(all_layers)>MAX_LAYERS:raise ValueError("Too many layers")
    ids=Counter(l.layer_id for l in all_layers if l.layer_id>=0)
    def find(group,prefix=""):
        siblings=Counter()
        for layer in group:
            siblings[layer.name]+=1
            label=f"{prefix}/{layer.name}" if prefix else layer.name
            fallback=f"{label}#{siblings[layer.name]}"
            key=f"id:{layer.layer_id}" if layer.layer_id>=0 and ids[layer.layer_id]==1 else f"path:{fallback}"
            if key==board_key and layer.kind=="artboard":return layer
            if layer.is_group():
                found=find(layer,fallback)
                if found is not None:return found
        return None
    board=find(archive)
    if board is None:raise ValueError("Artboard not found")
    x1,y1,x2,y2=board.bbox
    if (x2-x1)*(y2-y1)>MAX_PIXELS:raise ValueError("Artboard too large")
    if board.visible:
        crop=crop_saved_artboard(archive,board,saved_composite if saved_composite is not None else archive.topil())
        if crop is not None:
            return {"key":board_key,"width":crop.width,"height":crop.height,**({"image":crop} if raw else {"preview":preview_png(crop)}),"source":"saved-composite"}
    # In-memory only: display this board even if it was hidden, preserving child visibility.
    previous=[]
    ancestor=board
    try:
        while ancestor is not None and ancestor is not archive:
            previous.append((ancestor,ancestor.visible))
            ancestor.visible=True
            ancestor=ancestor.parent
        image=board.composite(force=False,viewport=board.bbox)
        return {"key":board_key,"width":x2-x1,"height":y2-y1,**({"image":image} if raw else {"preview":preview_png(image)}),"source":"rendered"}
    finally:
        for ancestor,visible in reversed(previous):
            ancestor.visible=visible


def inspect_layer_previews(path, keys, raw=False):
    archive=open_warm_archive(path)
    all_layers=list(archive.descendants())
    if len(all_layers)>MAX_LAYERS:raise ValueError("Too many layers")
    ids=Counter(l.layer_id for l in all_layers if l.layer_id>=0)
    by_key={}
    def walk(group,prefix="",board=None):
        siblings=Counter()
        for layer in group:
            siblings[layer.name]+=1
            label=f"{prefix}/{layer.name}" if prefix else layer.name
            fallback=f"{label}#{siblings[layer.name]}"
            key=f"id:{layer.layer_id}" if layer.layer_id>=0 and ids[layer.layer_id]==1 else f"path:{fallback}"
            current=layer if layer.kind=="artboard" else board
            by_key[key]=(layer,current)
            if layer.is_group():walk(layer,fallback,current)
    walk(archive)
    result={}
    for key in keys[:4]:
        if key not in by_key:continue
        layer,board=by_key[key]
        bounds=board.bbox if board is not None else (0,0,archive.width,archive.height)
        w,h=bounds[2]-bounds[0],bounds[3]-bounds[1]
        previous=[]
        try:
            if w*h>MAX_PIXELS or w<=0 or h<=0:raise ValueError("Preview dimensions exceed the limit")
            ancestor=layer
            while ancestor is not archive and ancestor is not None:
                previous.append((ancestor,ancestor.visible))
                ancestor.visible=True
                ancestor=ancestor.parent
            image=layer.composite(viewport=bounds,color=0,alpha=0,force=False)
            if image is None:
                image=Image.new("RGBA",(w,h))
            alpha_bounds=image.convert("RGBA").getchannel("A").getbbox()
            result[key]={"width":w,"height":h,**({"image":image} if raw else {"preview":preview_png(image)}),"name":layer.name,"alphaBounds":alpha_bounds}
        except Exception as exc:
            result[key]={"width":w,"height":h,"error":f"无法渲染图层：{type(exc).__name__}"}
        finally:
            for ancestor,visible in reversed(previous):ancestor.visible=visible
    return result

def highlight_image(path: Path, scope: str, key: str):
    # 预览和高亮使用相同的源图、可见性和局部坐标。
    if not path.stat().st_size:
        return None
    if path.stat().st_size > MAX_SOURCE_BYTES:
        raise ValueError("PSD too large")
    if scope == "layer":
        layer = inspect_layer_previews(path, [key], raw=True).get(key)
        if layer is None:
            return None
        if "error" in layer:
            raise ValueError(layer["error"])
        return layer["image"]
    if scope == "artboard":
        try:
            return inspect_artboard(path, key, raw=True)["image"]
        except ValueError as exc:
            if str(exc) == "Artboard not found":
                return None
            raise
    archive=PSDImage.open(path)
    if archive.width * archive.height > MAX_PIXELS:
        raise ValueError("PSD canvas too large")
    image=archive.topil()
    if image is None:
        raise ValueError("PSD has no saved composite")
    return image


def difference_masks(before, after):
    # 比较原始像素及透明度；完全透明像素的隐藏色值不构成可见差异。
    a=before.convert("RGBA") if before is not None else None
    b=after.convert("RGBA") if after is not None else None
    def occupied(im):
        return im.getchannel("A").point([0]+[255]*255) if im is not None else None
    ma,mb=occupied(a),occupied(b)
    if a is None or b is None:
        return ma,mb
    w,h=min(a.width,b.width),min(a.height,b.height)
    if not w or not h:
        return ma,mb
    # 分带比较，限制临时数组占用，避免大图或极宽图片消耗过多内存。
    rows=max(1,min(256,1_000_000//w))
    for y in range(0,h,rows):
        end=min(h,y+rows)
        box=(0,y,w,end)
        x=np.asarray(a.crop(box),dtype=np.uint8)
        z=np.asarray(b.crop(box),dtype=np.uint8)
        aa,ba=x[:,:,3],z[:,:,3]
        diff=(aa!=ba)
        # 在预乘透明度的整数空间精确比较，过滤透明色噪音。
        for c in range(3):
            diff |= x[:,:,c].astype(np.uint16)*aa != z[:,:,c].astype(np.uint16)*ba
        ma.paste(Image.fromarray(((aa!=0)&diff).astype(np.uint8)*255),(0,y))
        mb.paste(Image.fromarray(((ba!=0)&diff).astype(np.uint8)*255),(0,y))
    return ma,mb


def preview_dimensions(size):
    # 与 Pillow 缩略图的宽高比舍入规则保持一致。
    w,h=size
    if max(w,h)<=MAX_PREVIEW:
        return size
    ratio=w/h
    def nearest(n,score):
        return max(1,min(math.floor(n),math.ceil(n),key=score))
    if ratio<=1:
        return nearest(MAX_PREVIEW*ratio,lambda n:abs(ratio-n/MAX_PREVIEW)),MAX_PREVIEW
    return MAX_PREVIEW,nearest(MAX_PREVIEW/ratio,lambda n:0 if n==0 else abs(ratio-MAX_PREVIEW/n))


def highlight_overlay(mask, color):
    if mask is None or mask.getbbox() is None:
        return None
    w,h=mask.size
    tw,th=preview_dimensions(mask.size)
    if (tw,th)!=(w,h):
        # 缩小时取最大值，不取平均，保证单像素变化仍保留。
        arr=np.asarray(mask)
        if tw<w:
            arr=np.maximum.reduceat(arr,np.arange(tw,dtype=np.int64)*w//tw,axis=1)
        if th<h:
            arr=np.maximum.reduceat(arr,np.arange(th,dtype=np.int64)*h//th,axis=0)
        mask=Image.fromarray(arr)
    # 半透明高亮与柔和外发光使细小差异更容易辨认。
    core=mask.point(lambda v:round(v*0.70))
    halo=mask.filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.GaussianBlur(3.5)).point(lambda v:round(v*0.85))
    alpha=ImageChops.screen(core,halo)
    overlay=Image.new("RGBA",mask.size,color)
    overlay.putalpha(alpha)
    return preview_png(overlay)


def inspect_highlight(before: Path, after: Path, scope: str, key: str):
    if scope not in ("document","artboard","layer"):
        raise ValueError("Invalid highlight scope")
    a=highlight_image(before,scope,key)
    b=highlight_image(after,scope,key)
    ma,mb=difference_masks(a,b)
    return {"before":highlight_overlay(ma,(255,65,86,255)),
            "after":highlight_overlay(mb,(39,242,118,255))}


def warm_scope(archive, composite, scope, key):
    # 每个范围只渲染一次，预览图与差异高亮共享原始图像。
    if archive is None:
        return None,None
    if scope=="document":
        if composite is None:
            raise ValueError("PSD 没有已保存的合成图")
        return composite,None
    if scope=="artboard":
        try:
            result=inspect_artboard(archive,key,raw=True,saved_composite=composite)
        except ValueError as exc:
            if str(exc)=="Artboard not found":
                return None,None
            raise
    elif scope=="layer":
        result=inspect_layer_previews(archive,[key],raw=True).get(key)
        if result is None:
            return None,None
    else:
        raise ValueError("非法预渲染范围")
    if "error" in result:
        raise ValueError(result["error"])
    image=result.pop("image")
    result["preview"]=preview_png(image)
    return image,result


def warm_comparison(before,after,requests,output):
    # 同一次后台任务只打开两个 PSD 一次，逐项写入缓存并立即通知前端。
    paths=(before,after)
    archives=[open_warm_archive(p) if p.stat().st_size else None for p in paths]
    composites=[a.topil() if a is not None else None for a in archives]
    used=0
    for item in requests:
        a=b=ma=mb=ap=bp=None
        scope,key=item["scope"],item["key"]
        try:
            a,ap=warm_scope(archives[0],composites[0],scope,key)
            b,bp=warm_scope(archives[1],composites[1],scope,key)
            ma,mb=difference_masks(a,b)
            value={"before":highlight_overlay(ma,(255,65,86,255)),
                   "after":highlight_overlay(mb,(39,242,118,255)),
                   "beforePreview":ap,"afterPreview":bp}
        except Exception as exc:
            value={"error":"无法预渲染："+type(exc).__name__+"："+str(exc)}
        data=json.dumps(value,ensure_ascii=False,separators=(",",":")).encode("utf-8")
        name="scope-"+uuid.uuid4().hex+".json"
        (output/name).write_bytes(data)
        used+=len(data)
        print(json.dumps({"scope":scope,"key":key,"file":name,"size":len(data)},ensure_ascii=True),flush=True)
        del data,value
        # 单个范围可能较大，限制一次写入批次的总大小，后续范围由前端重新排队。
        if used>=128*1024*1024:
            break


if __name__ == "__main__":
    if len(sys.argv) not in (2,3,4,6):
        sys.exit("Usage: inspect_psd.py <PSD/PSB> [--summary | --artboard <key> | --layers <json>]")
    sys.stdout.reconfigure(encoding="utf-8")
    if len(sys.argv)==6 and sys.argv[2]=="--warm":
        warm_comparison(Path(sys.argv[1]),Path(sys.argv[3]),json.loads(Path(sys.argv[4]).read_text(encoding="utf-8")),Path(sys.argv[5]))
        sys.exit(0)
    elif len(sys.argv)==6 and sys.argv[2]=="--highlight":
        result=inspect_highlight(Path(sys.argv[1]),Path(sys.argv[3]),sys.argv[4],sys.argv[5])
    elif len(sys.argv)==4 and sys.argv[2]=="--layers":
        result=inspect_layer_previews(Path(sys.argv[1]),json.loads(sys.argv[3]))
    elif len(sys.argv)==4 and sys.argv[2]=="--artboard":
        result=inspect_artboard(Path(sys.argv[1]),sys.argv[3])
    elif len(sys.argv)==3 and sys.argv[2]=="--summary":result=inspect(Path(sys.argv[1]),with_previews=False)
    elif len(sys.argv)==2:result=inspect(Path(sys.argv[1]))
    else:sys.exit("Invalid arguments")
    print(json.dumps(result, ensure_ascii=False, separators=(",", ":")))
