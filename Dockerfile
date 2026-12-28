FROM node:22-alpine
WORKDIR /app
COPY server ./server
COPY public ./public
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
ENV PORT=8080 HOST=0.0.0.0 DATA_DIR=/data NODE_ENV=production SECURE_COOKIES=1
RUN mkdir -p /data && chown -R node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:8080/api/status || exit 1
CMD ["node","server/server.js"]
