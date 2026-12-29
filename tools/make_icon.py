"""Generate the PSD Diff icon: P plus delta, inspired by dark-blue design tools."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

S=4
im=Image.new("RGBA",(256*S,256*S))
d=ImageDraw.Draw(im)
d.rounded_rectangle((8*S,8*S,248*S,248*S),radius=40*S,fill="#001E36")
# A distinctive P and delta (change), rather than copying Photoshop's Ps logo.
blue="#31A8FF"
font=ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf",139*S)
label="P\u0394"
# Tight but balanced tracking using individually measured glyphs.
bbox=d.textbbox((0,0),label,font=font)
width=bbox[2]-bbox[0]
height=bbox[3]-bbox[1]
x=(256*S-width)/2-bbox[0];y=(256*S-height)/2-bbox[1]
d.text((int(x),int(y)),label,font=font,fill=blue)
im=im.resize((256,256),Image.Resampling.LANCZOS)
out=Path(__file__).resolve().parent.parent/"assets"/"icon.png"
out.parent.mkdir(exist_ok=True)
im.save(out,optimize=True)
print(out)
