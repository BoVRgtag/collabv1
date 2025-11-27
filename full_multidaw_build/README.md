Full Multi-DAW (Prototype) - README

This package includes:
- Electron app (app/)
- WebSocket + API server (server/)
- Sample upload and project save/load

Quick start (on your Mac - recommended Node v18 for macOS 11.7.10):
1) Unzip the archive
2) Open Terminal and cd into the project folder
3) Install dependencies:
   npm install
4) Start the server (in one terminal):
   npm run start-server
5) Start the electron app (in another terminal):
   npm start

Build a mac .app using electron-builder:
   npm install electron-builder --save-dev
   npm run dist
The build will output a dist/ folder containing the .app and dmg.

Notes:
- This is a prototype. For production, enable HTTPS (wss), authentication, and file size limits.
- If node crashes due to OS compatibility, install Node v18.17.1 for macOS 11 (Big Sur).
