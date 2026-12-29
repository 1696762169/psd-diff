"""Package the independent PSD Diff skill; use one source of truth for runtime code."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import shutil, sys

root=Path(__file__).resolve().parent.parent
files={
    "SKILL.md":"skill/SKILL.md",
    "scripts/src/cli.js":"src/cli.js",
    "scripts/src/backend.js":"src/backend.js",
    "scripts/src/compare.js":"src/compare.js",
    "scripts/python/inspect_psd.py":"python/inspect_psd.py",
    "scripts/pyproject.toml":"pyproject.toml",
    "scripts/uv.lock":"uv.lock",
}
dist=root/"dist";dist.mkdir(exist_ok=True)
target=dist/"psd-diff-skill.zip"
with ZipFile(target,"w",ZIP_DEFLATED) as z:
    for dst,src in files.items():z.write(root/src,"psd-diff/"+dst)
with ZipFile(target) as z:assert z.testzip() is None
for arg in sys.argv[1:]:
    dest=Path(arg).resolve()
    if dest.name!="psd-diff":raise ValueError("Destination must be named psd-diff")
    if dest.exists() and not (dest/"SKILL.md").is_file():raise ValueError("Existing destination is not a skill")
    for dst,src in files.items():
        out=dest/dst;out.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(root/src,out)
    print("Installed skill files:",dest)
print("Portable archive:",target,target.stat().st_size,"bytes")
