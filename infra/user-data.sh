#!/bin/bash
# First-boot setup (cloud-init runs this once). Output: /var/log/cloud-init-output.log
set -euxo pipefail

# Docker, and the ECR credential helper so `docker pull` authenticates with the
# instance role (no `docker login`, no stored password).
dnf install -y docker amazon-ecr-credential-helper

# Log rotation for the json-file driver (design doc decision I).
mkdir -p /etc/docker
cat > /etc/docker/daemon.json <<'JSON'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" }
}
JSON

# Amazon Linux doesn't package the compose plugin. Pinned version, checked
# against the checksum published with that release.
COMPOSE_VERSION=v5.8.1
COMPOSE_SHA256=e169103deb35aa6633a78eca0a2a0658275d573dd689a33c839c71badfa00cce
PLUGIN_DIR=/usr/local/lib/docker/cli-plugins
mkdir -p "$PLUGIN_DIR"
curl -fsSL -o "$PLUGIN_DIR/docker-compose" \
  "https://github.com/docker/compose/releases/download/$COMPOSE_VERSION/docker-compose-linux-aarch64"
echo "$COMPOSE_SHA256  $PLUGIN_DIR/docker-compose" | sha256sum -c -
chmod +x "$PLUGIN_DIR/docker-compose"

# Root runs the deploys (through SSM Run Command), so root's Docker config gets
# the credential helper.
mkdir -p /root/.docker
echo '{ "credsStore": "ecr-login" }' > /root/.docker/config.json

systemctl enable --now docker

# 1 GB swap: headroom for 2 GB of RAM if Next.js and Postgres peak together.
if [ ! -f /swapfile ]; then
  dd if=/dev/zero of=/swapfile bs=1M count=1024
  chmod 600 /swapfile
  mkswap /swapfile
  echo '/swapfile none swap defaults 0 0' >> /etc/fstab
fi
swapon -a

# The deploy files (compose.yaml, Caddyfile, .env) live here.
mkdir -p /opt/chat
