FROM node:22-alpine
WORKDIR /app
COPY server ./server
COPY public ./public
COPY package.json package-lock.json ./
COPY tools/prepare-zatca-runtime.mjs ./tools/prepare-zatca-runtime.mjs
COPY third_party/oasis-ubl-2.1-invoice-xsd.zip ./third_party/oasis-ubl-2.1-invoice-xsd.zip
RUN npm ci --omit=dev --no-audit --no-fund && node tools/prepare-zatca-runtime.mjs
ENV PORT=8080 HOST=0.0.0.0 DATA_DIR=/data NODE_ENV=production SECURE_COOKIES=1
RUN mkdir -p /data && chown -R node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:8080/api/status || exit 1
CMD ["node","server/server.js"]
