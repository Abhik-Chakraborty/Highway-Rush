# ---- build: compile the TypeScript (client, server and site pages) with Node ----
# Node version is pinned here (this is what controls it for a Docker deploy, not any blueprint env var).
FROM node:22.13.0-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY game ./game
COPY server ./server
COPY tools ./tools
RUN npm run build

# ---- run: Node with only the compiled server + resources (no node_modules: zero runtime deps) ----
FROM node:22.13.0-slim
WORKDIR /app
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/server/resources ./server/resources
USER node
ENV PORT=8080
EXPOSE 8080
CMD ["node", "server/dist/main.js"]
