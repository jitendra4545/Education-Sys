FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
ARG VITE_API_URL=/api
ARG VITE_ENABLE_PASSWORD_RESET=false
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_ENABLE_PASSWORD_RESET=$VITE_ENABLE_PASSWORD_RESET
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
