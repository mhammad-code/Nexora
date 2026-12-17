FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
RUN mkdir -p /app/uploads
EXPOSE 3000
CMD ["npm", "run", "start"]

