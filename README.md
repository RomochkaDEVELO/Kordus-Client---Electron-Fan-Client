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
- Checks room mention counters in the background without switching rooms. Rooms with recent activity are checked every 3 seconds; other rooms every 30 seconds. Existing counters are baselined after the site finishes loading to avoid alerts for old mentions.
- Launch at startup and "Start minimized" options are available in Settings (Windows/macOS).
