from pathlib import Path
import sys
import base64
import io
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "python"))
from inspect_psd import difference_masks, highlight_overlay

a = Image.new("RGBA", (32, 32))
b = a.copy()
a.putpixel((5, 5), (20, 30, 40, 255))
b.putpixel((10, 10), (20, 30, 40, 255))
a.putpixel((15, 15), (200, 100, 0, 90))
b.putpixel((15, 15), (200, 100, 0, 91))
a.putpixel((20, 20), (100, 30, 20, 255))
b.putpixel((20, 20), (101, 30, 20, 255))
b.putpixel((25, 25), (255, 10, 100, 0))
old, new = difference_masks(a, b)
assert old.getpixel((5, 5)) == 255 and new.getpixel((5, 5)) == 0
assert old.getpixel((10, 10)) == 0 and new.getpixel((10, 10)) == 255
assert old.getpixel((15, 15)) == new.getpixel((15, 15)) == 255
assert old.getpixel((20, 20)) == new.getpixel((20, 20)) == 255
assert old.getpixel((25, 25)) == new.getpixel((25, 25)) == 0
assert difference_masks(a, Image.new("RGBA", (1, 1)))[0].getpixel((5, 5)) == 255
assert difference_masks(None, b)[0] is None
assert highlight_overlay(difference_masks(a, a)[0], (255, 65, 86, 255)) is None

def png(data):
    return Image.open(io.BytesIO(base64.b64decode(data.split(",",1)[1]))).convert("RGBA")

red = png(highlight_overlay(old, (255, 65, 86, 255)))
green = png(highlight_overlay(new, (39, 242, 118, 255)))
assert red.getpixel((5,5))[:3] == (255,65,86)
assert green.getpixel((10,10))[:3] == (39,242,118)
assert red.getpixel((5,5))[3] > red.getpixel((6,5))[3] > 0
assert green.getpixel((10,10))[3] > green.getpixel((12,10))[3] > 0
# 单像素的变化在缩略预览中仍应可见。
large=Image.new("L",(4096,2048))
large.putpixel((4095,2047),255)
small=png(highlight_overlay(large,(39,242,118,255)))
assert small.size==(1800,900)
assert small.getchannel("A").getpixel((1799,899))>0
print("方向性、透明度、色彩、尺寸变化、透明 RGB、外发光及单像素缩放测试通过")
