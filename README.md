# TinyFlash - TinyOwl firmware flasher

Back up, install and restore firmware on TinyOwl devices straight from Chrome or Edge - nothing to install.

**[flash.tinyowllabs.com](https://flash.tinyowllabs.com/)**

| Device | Link |
|---|---|
| TinyMakerWiFi (TinyMaker MSLA printer) | [flash.tinyowllabs.com/tinymakerwifi](https://flash.tinyowllabs.com/tinymakerwifi) |
| TinyLaser (Hanboost T1 / T1 Pro engraver) | [flash.tinyowllabs.com/tinylaser](https://flash.tinyowllabs.com/tinylaser) |

## What it does

- **Back up** - reads the whole flash and saves a `.bin` plus a `.json` passport (chip, MAC, flash size, SHA-256, firmware found) to a folder you choose. The backup holds your WiFi password: keep it private.
- **Install** - a stable or beta GitHub release of the device's firmware, or a file from your computer. Checks the image before writing (integrity, chip, the right product) and verifies the flash with MD5 afterwards. *Keep my settings* writes only the app, so WiFi and settings stay.
- **Restore** - writes a backup back. Lists the backups in a folder and only lets you pick ones made on the connected device.

Everything happens between your browser and the device; nothing you back up or flash is uploaded anywhere.

## How it is built

- `site/` - the page: plain HTML, CSS and JavaScript, no build step.
- `site/profiles/<id>.json` - everything that differs between devices (chip, flash size, release repository, files). A new device is a new profile.
- `site/vendor/esptool-js-0.7.1.js` - [esptool-js](https://github.com/espressif/esptool-js) by Espressif (Apache-2.0, see `esptool-js-LICENSE.txt`).
- `src/worker.js` - a Cloudflare Worker that serves the page and proxies `/gh/<owner>/<repo>/<tag>/<file>.bin` from GitHub Releases (browsers can't download release assets directly - no CORS). Only repositories listed in the profiles are allowed.

Run locally:

```
npx wrangler dev --port 8790
```

then open `http://localhost:8790/tinymakerwifi`.
