#!/usr/bin/env bash
set -euo pipefail

export HOME=/root AWS_REGION=ap-south-1

cd /opt/chat
exec 9>/run/lock/chat-deploy.lock
flock 9

TAG=$(aws ssm get-parameter --name /chat/deploy/image-tag --query Parameter.Value --output text)
[[ "$TAG" =~ ^[0-9a-f]{7,40}$ ]] || { echo "bad image tag: $TAG" >&2; exit 1; }

APP_HOST=$(aws ssm get-parameter --name /chat/config/app-host --query Parameter.Value --output text)
API_HOST=$(aws ssm get-parameter --name /chat/config/api-host --query Parameter.Value --output text)
POSTGRES_PASSWORD=$(aws ssm get-parameter --name /chat/secret/postgres-password \
	--with-decryption --query Parameter.Value --output text)

ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
REGISTRY="$ACCOUNT.dkr.ecr.$AWS_REGION.amazonaws.com"

docker pull "$REGISTRY/chat-deploy:$TAG"
CID=$(docker create "$REGISTRY/chat-deploy:$TAG" none)
docker cp "$CID:/compose.yaml" compose.yaml
docker cp "$CID:/Caddyfile" Caddyfile
docker cp "$CID:/deploy.sh" deploy.sh.new
docker cp "$CID:/chat-deploy.service" chat-deploy.service.new
docker rm "$CID"

# Update this script for the next deploy. mv swaps the file in one step, so the
# copy running now is unaffected. A syntax error stops the deploy here.
bash -n deploy.sh.new
chmod 755 deploy.sh.new
mv -f deploy.sh.new deploy.sh

UNIT=/etc/systemd/system/chat-deploy.service
if ! cmp -s chat-deploy.service.new "$UNIT"; then
	install -m 644 chat-deploy.service.new "$UNIT"
	systemctl daemon-reload
fi
rm -f chat-deploy.service.new

umask 077
cat > .env<<EOF
APP_HOST=$APP_HOST
API_HOST=$API_HOST
POSTGRES_PASSWORD=$POSTGRES_PASSWORD
SERVER_IMAGE=$REGISTRY/chat-server:$TAG
WEB_IMAGE=$REGISTRY/chat-web:$TAG
MIGRATE_IMAGE=$REGISTRY/chat-migrate:$TAG
CADDYFILE_SHA256=$(sha256sum Caddyfile | cut -d' ' -f1)
EOF
chmod 600 .env

docker compose --profile tools pull web server migrate
docker compose run --rm -T migrate up
docker compose up -d --no-build
docker image prune -af --filter "until=168h"


