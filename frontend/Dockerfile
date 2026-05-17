# frontend/Dockerfile — Producción / Staging
# Copia todos los archivos del frontend al contenedor Nginx
FROM nginx:1.25-alpine
COPY index.html          /usr/share/nginx/html/index.html
COPY game.js             /usr/share/nginx/html/game.js
COPY style.css           /usr/share/nginx/html/style.css
COPY login.html          /usr/share/nginx/html/login.html
COPY login.js            /usr/share/nginx/html/login.js
COPY ranking.html        /usr/share/nginx/html/ranking.html
COPY ranking.js          /usr/share/nginx/html/ranking.js
COPY shop.html           /usr/share/nginx/html/shop.html
COPY shop.js             /usr/share/nginx/html/shop.js
COPY pixel-editor.html   /usr/share/nginx/html/pixel-editor.html
COPY pixel-editor.js     /usr/share/nginx/html/pixel-editor.js
EXPOSE 80