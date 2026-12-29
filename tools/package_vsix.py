"""Build an offline VSIX using the standard OPC/VSIX manifest layout.
Only explicitly listed runtime files are included; fixtures and dependencies remain local.
"""
import json
from pathlib import Path
from xml.sax.saxutils import escape
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parent.parent
p = json.loads((root / "package.json").read_text(encoding="utf-8-sig"))
e = escape
version, name, publisher = map(e, (p["version"], p["name"], p["publisher"]))
manifest = f'''<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Id="{name}" Version="{version}" Language="en-US" Publisher="{publisher}"/>
    <DisplayName>{e(p["displayName"])}</DisplayName>
    <Description xml:space="preserve">{e(p["description"])}</Description>
    <Categories>Other</Categories>
    <Icon>extension/assets/icon.png</Icon>
    <Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="{e(p["engines"]["vscode"])}"/><Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value=""/><Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value=""/></Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
  <Dependencies/>
  <Assets><Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/assets/icon.png" Addressable="true"/><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/><Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/></Assets>
</PackageManifest>'''
types = '''<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="json" ContentType="application/json"/>
 <Default Extension="js" ContentType="application/javascript"/>
 <Default Extension="py" ContentType="text/plain"/>
 <Default Extension="png" ContentType="image/png"/>
 <Default Extension="md" ContentType="text/markdown"/>
 <Default Extension="vsixmanifest" ContentType="text/xml"/>
</Types>'''
target = root / f'{p["name"]}.vsix'
files = ["package.json", "README.md", "src/extension.js", "src/backend.js", "src/compare.js", "python/inspect_psd.py", p["icon"]]
with ZipFile(target, "w", ZIP_DEFLATED) as z:
    z.writestr("[Content_Types].xml", types)
    z.writestr("extension.vsixmanifest", manifest)
    for rel in files:
        z.write(root / rel, "extension/" + rel)
with ZipFile(target) as z:
    assert z.testzip() is None
    print("Package files:", *z.namelist(), sep="\n")
print(target, target.stat().st_size, "bytes")
