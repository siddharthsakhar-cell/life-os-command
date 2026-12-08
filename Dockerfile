FROM node:22-alpine
WORKDIR /app

COPY package.json ./
COPY server/package.json ./server/
COPY client/package.json ./client/

RUN npm --prefix server install --omit=dev && npm --prefix client install
COPY . .
RUN npm --prefix server install && npm --prefix server run build && npm --prefix client run build

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

CMD ["node", "server/dist/index.js"]
