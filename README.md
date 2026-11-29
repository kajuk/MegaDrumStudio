# MegaDrum Studio

A modern web-based manager for MegaDrum modules, rewritten from MegaDrum Manager FX (`MDMFX`). It runs directly in your browser without needing to install Java or traditional desktop software.

## Features
* **Browser-Based MIDI:** Connects directly to your MegaDrum module using Web MIDI with full SysEx support.
* **Firmware Updates:** Supports flashing encrypted `.bin` firmware files directly from the app.
* **Offline Access:** Can be installed as a standalone desktop or mobile app (PWA) for offline use.
* **Customizable Appearance:** Includes multiple visual themes.

## Getting Started (No Installation Required)

1. Connect your MegaDrum module to your computer via USB.
2. Open **[MegaDrum Studio](https://kajuk.github.io/MegaDrumStudio/)** in a Chromium-based browser (**Chrome**, **Edge**, **Opera**, or **Brave**). *(Note: Firefox and Safari do not support Web MIDI).*
3. When prompted by your browser, **allow MIDI device access** (including SysEx permissions) so the app can communicate with your module.

## Optional: Install as an Offline Desktop App

You can install MegaDrum Studio so it launches from your desktop or applications menu like a regular program and works without an internet connection:

1. Open [https://kajuk.github.io/MegaDrumStudio/](https://kajuk.github.io/MegaDrumStudio/) in Chrome or Edge.
2. Look for the **Install** icon (a computer screen with a downward arrow) on the right side of the browser's address bar, or open the browser menu (`⋮`) and select **Install MegaDrum Studio**.
3. Follow the prompt to add it to your system.

---

## For Developers: Run Locally

If you want to modify the code or run a local development server:

1. Clone the repository and install dependencies:
   ```bash
   npm install
   npm run dev
   ```
2. Open `http://localhost:3000` in your browser.

To build a production bundle (`dist/`):
```bash
npm run build
npm run preview
```
