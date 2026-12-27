FROM node:22-alpine
WORKDIR /app

COPY package.json ./
RUN npm install

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000

RUN addgroup -S nodejs && adduser -S appuser -G nodejs && \
    mkdir -p /app/data && chown -R appuser:nodejs /app/data

USER appuser
EXPOSE 3000

CMD ["npm", "run", "start"]
