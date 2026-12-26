# OpenDive

**OpenDive** is an enhanced, open-source AI desktop agent for Windows, macOS, and Linux — forked from [Opensky](https://github.com/saadkamal/opensky) under the MIT License.

## What's New in OpenDive

### Core Desktop Intelligence & Control
- **Auto-Pause & Idle Auto-Resume (`app/auto-resume.js`, `app/main.js`):**
  - Touching the mouse or keyboard while OpenDive is working automatically pauses (`"Paused · You took control"`).
  - Once mouse and keyboard stay idle for 3.5 seconds, OpenDive automatically resumes without needing a click.
  - Pressing `Esc`, clicking `Stop`, typing in the bar, or having an Approval popup open disables auto-resume so you stay 100% in control.
- **Full Windows Drag & Drop (`app/native.js`, `app/main.js`):**
  - Native Win32 `SendInput` / `SetCursorPos` interpolated mouse drag-and-drop execution for `drag` (`x, y, x2, y2`) actions (plus Quartz macOS drag support), with guaranteed button release on cancellation or error.
- **Universal Windows App Search (`app/windows-apps.js`):** Open any installed Windows app via Start Menu (`Get-StartApps`) instead of being limited to a hardcoded allowlist.
- **0–1000 Visual Coordinate Grid + Sharp 1920px Screenshots:** Draws a subtle coordinate grid onto screenshots sent to the AI for dramatically better click accuracy on small buttons, text fields, and taskbars.
- **Fewer False Pauses & Longer Autonomous Tasks:** Relaxed `patchMatches` tolerance and raised `maxRounds` from `20` to `50` steps.

### Voice, UI & Productivity
- **Live Transcription Captions Overlay (`app/bar.html`, `app/bar.css`, `app/bar.js`, `app/speech.js`):**
  - Real-time multi-line live captions strip inside the floating bar so you clearly see what OpenDive hears as you speak.
- **Magnetic Floating Bar (`app/bar-bounds.js`, `app/main.js`):**
  - Skydive-style smooth ease-out edge snapping — drag the bar near any screen edge or top/bottom center and it docks cleanly.
- **Bangla & Banglish Local Voice Commands (`app/languages.js`, `app/commands.js`):**
  - Zero-latency local support for Bengali and Romanized Bengali commands: `"নিচে স্ক্রল করো"` / `"niche scroll koro"`, `"উপরে স্ক্রল করো"` / `"upore scroll koro"`, `"থামো"` / `"thamo"`, `"ক্রোম খোলো"` / `"chrome kholo"`, `"নতুন ট্যাব খোলো"` / `"notun tab kholo"`, `"স্ক্রিনশট নাও"`, `"কপি করো"`, `"পেস্ট করো"`, `"পিছনে যাও"`, and more.
- **Wake-Word (`"Hey OpenDive"`) Support (`app/wake-word.js`, `app/commands.js`, `app/settings.js`):**
  - Supports `"Hey OpenDive"` (and `"হেই ওপেনডাইভ"`) prefix stripping and optional strict wake-word gating in **Settings → Voice**, with a 10-second active follow-up window when `"Hey OpenDive"` is spoken alone.
- **Quick Microphone & Monitor Selectors (`app/settings.js`, `app/presence.js`, `app/bar.js`, `app/main.js`):**
  - Switch audio input devices and active monitors directly from **Settings** or the **Tray Menu** with automatic fallback if a microphone is unplugged.
- **Custom Voice Routines & Action History (`app/routines.js`, `app/main.js`, `app/settings.js`):**
  - Save multi-step routines (e.g., `"Work mode"`: `open chrome`, `open vscode`, `volume 50`) and run them with a single spoken or typed command (`"Work mode"` / `"run routine Work mode"`).
  - Browse recent action history and convert recent actions into a saved routine in one click or command (`"save last 5 actions as routine Work mode"`).
- **Smart Clipboard Assistant (`app/clipboard-assistant.js`, `app/main.js`):**
  - Run text-only AI commands directly on your clipboard: `"summarize clipboard"`, `"translate clipboard to Bangla"`, `"reply to clipboard"`, `"fix grammar in clipboard"`, `"rewrite clipboard"`, `"explain clipboard"`, plus Bangla/Banglish equivalents.
- **Auto Model Fallback (`app/fallback.js`, `app/main.js`, `app/settings.js`):**
  - Configure a backup provider in **Settings → Your AI** to automatically switch when your primary AI hits rate limits (`429`), runs out of credits (`402`), is busy/overloaded (`503`/`529`), or times out. Local AI never silently falls back to cloud providers.
- **Windows System Quick Commands (`app/windows-system.js`, `app/main.js`):**
  - Instant local control over Windows Volume (`"volume up"`, `"volume down"`, `"mute"`, `"volume 50%"`, `"ভলিউম বাড়াও"`, `"volume komao"`) and Display Brightness (`"brightness up"`, `"brightness down"`, `"brightness 70%"`, `"ব্রাইটনেস বাড়াও"`, `"brightness komao"`).

### Integrations & Cloud Builds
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
