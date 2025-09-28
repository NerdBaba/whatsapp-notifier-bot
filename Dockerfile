# whatsapp-bot Dockerfile
# Base: Bun runtime on Debian for compatibility with Puppeteer/Chromium
FROM oven/bun:1-debian

# Install Chromium and common headless deps
RUN apt-get update && apt-get install -y \
    chromium \
    ca-certificates \
    fonts-liberation \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libc6 \
    libcairo2 \
    libcups2 \
    libdbus-1-3 \
    libexpat1 \
    libfontconfig1 \
    libgbm1 \
    libglib2.0-0 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libstdc++6 \
    libx11-6 \
    libx11-xcb1 \
    libxcb1 \
    libxcomposite1 \
    libxcursor1 \
    libxdamage1 \
    libxext6 \
    libxfixes3 \
    libxi6 \
    libxrandr2 \
    libxrender1 \
    libxss1 \
    libxtst6 \
    wget \
    xdg-utils \
  && rm -rf /var/lib/apt/lists/*

# Direct puppeteer to the system Chromium
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

# App directory
WORKDIR /app

# Install deps first (better layer caching)
COPY package.json .
RUN bun install --no-save

# Copy the rest of the bot sources
COPY . .

# Expose HTTP port and persist auth session
EXPOSE 4001
VOLUME ["/app/.wwebjs_auth"]

# Default config
ENV WHATSAPP_BOT_HOST=0.0.0.0
ENV WHATSAPP_BOT_PORT=4001

# Start the bot
CMD ["bun", "index.js"]
