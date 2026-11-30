FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY --chown=node:node server.js db.js ./
COPY --chown=node:node public ./public
USER node
EXPOSE 3001
CMD ["node","server.js"]
