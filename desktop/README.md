# Tandem Windows Desktop Shell (Electron)

Lightweight desktop wrapper for Tandem providing:

- Native Windows window + system tray menu
- Always-on-top **Ambient HUD** overlay (`?mode=ambient_hud`)
- Global OS-wide Emergency Kill Switch shortcut (`Ctrl+Shift+K` / `Cmd+Shift+K`)

## Quick Start

1. Start the Tandem server from the repository root:
   ```powershell
   npm run build
   npm start
   ```
2. Install Electron in `desktop/` and launch:
   ```powershell
   cd desktop
   npm install
   npm start
   ```
   Set `TANDEM_DESKTOP_URL` if running on a custom port (defaults to `http://127.0.0.1:5180`).

## Build a Windows Installer (`.exe`)

```powershell
cd desktop
npm run dist:win
```
The NSIS installer will be generated under `desktop/dist/`.
