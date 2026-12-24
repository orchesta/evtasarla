# The whole site in one image: docker build -t evtasarla .
FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production PORT=8787 DATA_DIR=/data
WORKDIR /srv
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
# the server shares the rules, the scoring and the texts with the browser code
COPY app ./app
COPY server ./server
COPY --from=build /src/dist ./dist
# pictures and the key of the server, unless S3 and SECRET are set
RUN mkdir /data && chown node /data
VOLUME /data
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --start-period=20s CMD wget -qO- http://127.0.0.1:8787/api/health || exit 1
CMD ["node", "server/main.ts"]
