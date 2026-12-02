FROM node:22-alpine
WORKDIR /app
COPY . .
VOLUME /app/data
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "src/index.js"]
