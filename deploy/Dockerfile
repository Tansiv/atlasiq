FROM node:22-alpine AS build

WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY frontend ./frontend
RUN npm run build
RUN npm prune --omit=dev

FROM node:22-alpine

WORKDIR /app
COPY package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY backend ./backend
COPY --from=build /app/frontend/dist ./frontend/dist
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD wget -qO- http://127.0.0.1:3000/health || exit 1
USER node
CMD ["node", "backend/server.mjs"]
