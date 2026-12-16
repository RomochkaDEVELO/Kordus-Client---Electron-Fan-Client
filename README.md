# Kordus Client (fan-made)

An unofficial desktop client for https://kordusclient.com/

## Run

```bash
npm install
npm start
```

## Build the installer

```bash
npm run dist
```

## How it works

- Opens the website in a dedicated window with Steam login and a persistent session.
- Closing the window minimizes the app to the system tray, where it keeps running in the background.
- Monitors new text on the page and shows a desktop notification when one of your configured nicknames appears (Tray → Settings…).
- Launch at startup and "Start minimized" options are available in Settings (Windows/macOS).
