#!/bin/bash
# One-command build script for Full Multi-DAW
echo "Installing dependencies..."
npm install
echo "Installing electron-builder..."
npm install --save-dev electron-builder
echo "Building .app..."
npm run dist
echo "✅ Build complete! .app is in dist/mac/"
