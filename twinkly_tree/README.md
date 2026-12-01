# Twinkly 700 3D Tree Engine — Home Assistant OS Add-on

Always-on headless 25 fps volumetric shader & Tapo L920 (`light.paris`) backdrop engine for Twinkly HD 700 RGB+W strings.

## Install on `homeassistant-sydney`

### Option A: GitHub Add-on Repository (Recommended)
1. In Home Assistant: **Settings → Add-ons → Add-on Store → ⋮ (top right) → Repositories** → add `https://github.com/muttonworks/twinkly-tree-addon`.
2. Click **Twinkly 700 3D Tree Engine → Install → Start** (and enable **Start on boot** + **Watchdog**).

### Option B: Local `/addons` Folder
1. Copy `twinkly_tree/` into `/addons/twinkly_tree` on `homeassistant-sydney` (via Samba or Terminal & SSH add-on).
2. In Home Assistant: **Settings → Add-ons → Add-on Store → ⋮ → Check for updates**.
3. Under **Local add-ons**, click **Twinkly 700 3D Tree Engine → Install → Start**.

## Rebuilding After Shader Edits
```bash
npm run build:addon
```
This re-bundles `src/tree/` + `src/daemon/haState.ts` into `twinkly_tree/app/engine.mjs` (~62 KB, zero npm dependencies inside the container).

## HA Helper Entities
Created automatically via `npm run setup:ha-helpers`:
- `input_boolean.tree_enabled`
- `input_select.tree_scene`
- `input_select.tree_palette`
- `input_number.tree_brightness`
- `input_number.tree_speed`
- `input_number.tree_scale`
- `input_boolean.tree_sync_paris`
- `input_number.tree_paris_brightness`
- `input_button.tree_firework`
