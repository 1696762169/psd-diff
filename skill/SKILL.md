---
name: psd-diff
description: Inspect Git changes in Photoshop PSD/PSB assets or compare two PSD/PSB files; report changed layers, pixels, masks, meaningful metadata, and optionally render isolated changed-layer or artboard previews. Use when asked to analyze PSD diffs or verify PSD modifications without launching Photoshop or VS Code.
---

# PSD Diff

Use the bundled CLI to compare PSD files read-only. It shares the extension's comparison logic and suppresses common save-time metadata, derived group bounds, and normalized vector-path false positives. No dependency on the PSD Diff repository or any project checkout other than the PSDs being compared.

Resolve the skill directory from this SKILL.md location. The entry point is scripts/src/cli.js, invoked with Node.js; the Python runtime uses scripts/.venv by default. If it is missing, run uv sync --locked in the skill's scripts directory (prefer --offline on a machine with the dependencies cached); do not alter the target project's Python environment. Alternatively pass --python with an interpreter that has the locked dependencies.

## Git comparison

From any directory, run (substitute absolute skill and repository paths):

    node "<skill>/scripts/src/cli.js" --repo "<repository>" --file "art/example.psd" --base HEAD --target WORKTREE --json

- HEAD vs WORKTREE: all uncommitted changes. INDEX vs WORKTREE: unstaged changes. HEAD vs INDEX: staged changes. Git revisions, branches and tags also work. For a rename, pass --old-file on the base side.
- Compare standalone copies: --before "<old.psd>" --after "<new.psd>" --json.
- Read counts, layers (stable key, path, status, fields, visual), metadata, warnings, exact, complete, and compositeChanged. For a no-change decision, exact=true is strongest; no detected changes is not the same as identical files. If complete=false or warnings exist, say what is incomplete.
- Default mode outputs a compact text report; --json is structured. No full pixel data or base64 images are emitted.

## Optional preview

Only when visual inspection would help, rerun the same compare command with --render-layer "<key>" or --render-artboard "<key>" and --output-dir "<new temporary directory>". It writes before.png/after.png for existing sides; missing layers are reported explicitly. A layer preview preserves the full artboard or canvas and transparent surrounding area. Inspect the preview files, then clean up those temporary files when no longer needed. Existing output files are not overwritten. The renderer may not exactly reproduce every Photoshop effect.

Do not use this tool to modify, stage, restore, or commit source PSDs; it is for inspection. Do not install another editor or start a GUI for ordinary diff analysis.
