# La imagen base sale del registro publico de Amazon (ECR), no de Docker Hub,
# igual que en ec4-console, ec4toast-node y ec4onsign-node.
#
# Docker Hub limita los pulls anonimos por IP y los builders comparten IP con
# muchos proyectos: devolvia 429. Se paso a mirror.gcr.io (el cache de Google) y
# en Railway ese tambien empezo a devolver 429 en los otros repos.
#
# oven/bun no esta en ECR, asi que se parte de la imagen oficial de Node y Bun
# se instala desde npm, fijado a una version. Debian y no Alpine: Bun y los
# motores de Prisma traen binarios para glibc sin vueltas.
FROM public.ecr.aws/docker/library/node:22-slim

# openssl: lo necesitan los motores de Prisma para detectar la version al
# generar el cliente. curl: para revisar el nodo desde la Console de Railway
# (la imagen slim no trae ni curl ni wget).
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g bun@1.4.3 \
    && bun --version

WORKDIR /app

# El lockfile va antes del codigo para que Docker reuse la capa de dependencias
# mientras solo cambie el codigo. --frozen-lockfile obliga a instalar las
# versiones exactas del lock, para que el build sea reproducible.
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

# Prisma va ANTES del codigo, y no despues.
#
# `prisma generate` baja los motores de la base (decenas de MB) y es el paso mas
# lento del build. Puesto despues de COPY . ., cualquier cambio de una linea de
# codigo invalidaba su capa y lo hacia correr de nuevo entero. Copiando solo el
# schema, la capa se reusa mientras el schema no cambie: un deploy que solo toca
# codigo se saltea la descarga.
#
# El cliente generado vive en node_modules/, que el .dockerignore deja fuera del
# contexto, asi que el COPY . . de abajo no lo pisa.
COPY prisma ./prisma
RUN bunx prisma generate

COPY . .

EXPOSE 8080
CMD ["bun", "run", "start"]
