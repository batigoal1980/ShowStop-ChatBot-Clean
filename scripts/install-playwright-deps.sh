#!/bin/bash
# Install Playwright system dependencies for Railway
# This script attempts to install dependencies using available package managers

set -e

echo "🔧 Installing Playwright system dependencies..."

# Try to detect and install dependencies
if command -v apt-get &> /dev/null && [ -w /etc ]; then
  echo "📦 Using apt-get to install dependencies..."
  apt-get update -qq || true
  apt-get install -y -qq \
    libnss3 \
    libatk1.0-0 \
    libatk-bridge2.0-0 \
    libcups2 \
    libxkbcommon-x11-0 \
    libxcomposite1 \
    libxdamage1 \
    libxrandr2 \
    libgbm1 \
    libpango-1.0-0 \
    libcairo2 \
    libasound2 \
    libglib2.0-0 \
    libgtk-3-0 \
    2>/dev/null || echo "⚠️  System dependencies installation skipped (may not be available in this environment)"
elif command -v yum &> /dev/null && [ -w /etc ]; then
  echo "📦 Using yum to install dependencies..."
  yum install -y -q \
    nss \
    atk \
    cups-libs \
    libxkbcommon \
    libXcomposite \
    libXdamage \
    libXrandr \
    mesa-libgbm \
    pango \
    cairo \
    alsa-lib \
    glib2 \
    gtk3 \
    2>/dev/null || echo "⚠️  System dependencies installation skipped (may not be available in this environment)"
else
  echo "⚠️  No supported package manager found or insufficient permissions."
  echo "   Playwright will attempt to run with existing system libraries."
  echo "   If this fails, consider using a Dockerfile instead of Nixpacks."
fi

# Install Playwright browsers
echo "🌐 Installing Playwright Chromium..."
npx playwright install chromium || {
  echo "⚠️  Playwright install failed, but continuing..."
  exit 0
}

echo "✅ Playwright setup complete!"
