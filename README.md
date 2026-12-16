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
- Removed message elements can be viewed from the tray menu. Captured messages are kept only in memory (up to 1,000) and cleared when the app exits; site updates may also remove messages from the page.
- Shares Discord Rich Presence with the current room and buttons to open the website or download the client. Discord desktop must be running.
- Launch at startup and "Start minimized" options are available in Settings (Windows/macOS).
