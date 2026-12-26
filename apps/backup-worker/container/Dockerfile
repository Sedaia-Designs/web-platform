# pg_dump's major version must match the server's.
FROM postgres:18-alpine

RUN apk add --no-cache nodejs

COPY server.mjs connection.mjs /srv/

# `wrangler dev` reaches the container through this port.
EXPOSE 8080

USER postgres
# Replaces the postgres image's entrypoint: no server is ever started here.
ENTRYPOINT ["node", "/srv/server.mjs"]
CMD []
