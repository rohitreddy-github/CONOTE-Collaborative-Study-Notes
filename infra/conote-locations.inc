# Shared locations for every port in nginx.conf. $backend is set by the server block.
root /usr/share/nginx/html;
client_max_body_size 6m;

location /api/ {
    proxy_pass http://$backend;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}

# WebSockets: document sync and per-user events.
location ~ ^/(sync|user-events)$ {
    proxy_pass http://$backend;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
}

# The service worker must never be cached, or clients get stuck on an old build.
location = /sw.js {
    add_header Cache-Control "no-cache";
    try_files $uri =404;
}
location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
    try_files $uri =404;
}
location / {
    try_files $uri /index.html;
}
