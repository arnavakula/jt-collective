FROM mcr.microsoft.com/playwright:v1.44.0-jammy

WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx tsc

EXPOSE 8081
CMD ["node", "dist/index.js"]
