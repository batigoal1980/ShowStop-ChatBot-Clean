# Use Node.js 18 as base
FROM node:18-slim

# Install Playwright system dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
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
    && rm -rf /var/lib/apt/lists/*

# Set working directory
WORKDIR /app

# Copy package files
COPY package*.json ./
COPY client/package*.json ./client/

# Install dependencies
RUN npm ci --prefer-offline --no-audit && \
    cd client && npm ci --prefer-offline --no-audit && \
    cd ..

# Install Playwright browsers
RUN npx playwright install chromium

# Copy application files
COPY . .

# Build client
RUN cd client && CI=false DISABLE_ESLINT_PLUGIN=true npm run build && cd ..

# Clean up
RUN rm -rf client/node_modules && \
    rm -rf node_modules/.cache && \
    npm cache clean --force && \
    rm -rf client/build/static/js/*.map && \
    rm -rf client/build/sslogo.png

# Set environment variables
ENV NODE_ENV=production
ENV CI=false
ENV DISABLE_ESLINT_PLUGIN=true

# Expose port
EXPOSE 3000

# Start application
CMD ["npm", "run", "start:prod-with-cron"]
