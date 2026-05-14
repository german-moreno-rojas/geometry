# frontend/Dockerfile
# Imagen para PRODUCCIÓN y STAGING
#
# El frontend de GeoDash son archivos 100% estáticos:
#   index.html, game.js, style.css
# No hay framework ni proceso de build (no es React ni Vue).
# Solo necesitamos Nginx para servirlos.
#
# Nginx es perfecto aquí porque:
#   - Sirve archivos estáticos muy eficientemente
#   - La imagen alpine pesa ~23MB
#   - El docker-compose.prod.yml ya configura el caché y gzip en nginx.prod.conf

FROM nginx:1.25-alpine

# Copiar los tres archivos del juego al directorio que sirve Nginx
COPY index.html /usr/share/nginx/html/index.html
COPY game.js    /usr/share/nginx/html/game.js
COPY style.css  /usr/share/nginx/html/style.css

# Nginx escucha en el puerto 80 por defecto
EXPOSE 80

# No hace falta CMD — la imagen base de Nginx ya lo tiene configurado