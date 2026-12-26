# OpenDive

**OpenDive** is an enhanced, open-source AI desktop agent for Windows, macOS, and Linux — forked from [Opensky](https://github.com/saadkamal/opensky) under the MIT License.

## What's New in OpenDive
- **Universal Windows App Search:** Open any installed Windows app via Start Menu (`Get-StartApps`) instead of being limited to a hardcoded allowlist.
- **0–1000 Visual Coordinate Grid + Sharp 1920px Screenshots:** Draws a subtle coordinate grid onto screenshots sent to the AI for dramatically better click accuracy on small buttons, text fields, and taskbars.
- **Fewer False Pauses:** Relaxed `patchMatches` tolerance so hover effects, minor animations, and dynamic pages don't constantly trigger `"Paused · The target changed"`.
- **Longer Autonomous Tasks:** Raised `maxRounds` from `20` to `50` steps.
- **Drag Action Schema:** Added `drag` (`x, y, x2, y2`) action support in the command validator.
- **Google Antigravity Integration:**
  - `integrations/antigravity/opendive-mcp.js` — MCP server so Antigravity can control your desktop through OpenDive.
  - `integrations/antigravity/antigravity-bridge.py` — OpenAI-compatible local server powered by `google-antigravity` SDK so OpenDive can use Antigravity as a custom server.
- **Free Cloud `.exe` Builds:** Included `.github/workflows/build-windows.yml` to build Windows `.exe` installers on GitHub Actions with zero local RAM/storage load.

## Syncing Updates from Upstream Opensky
```powershell
git fetch upstream
git merge upstream/main
```

## License & Attribution
OpenDive is released under the [MIT License](LICENSE), based on [Opensky](https://github.com/saadkamal/opensky) by Saad Kamal and Opensky contributors.
