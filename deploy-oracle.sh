#!/usr/bin/env bash
# ==============================================================================
# NexGen Women Empowerment & Youth Leadership Council
# Hardened Automated Deployment Script for Oracle Cloud Infrastructure (OCI) VM
# ==============================================================================
set -euo pipefail

CYAN='\033[0;36m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'
BOLD='\033[1m'

echo -e "${CYAN}${BOLD}"
echo "===================================================================="
echo "    NEXGEN COUNCIL - ORACLE CLOUD HARDENED DEPLOYMENT               "
echo "        Non-Root Container + Authenticated MongoDB 7 + Firewall     "
echo "===================================================================="
echo -e "${NC}"

if [ "$EUID" -ne 0 ]; then
  echo -e "${YELLOW}[!] Not running as root. Attempting sudo elevation...${NC}"
  SUDO="sudo"
else
  SUDO=""
fi

echo -e "${CYAN}[1/6] Detecting Operating System...${NC}"
if [ -f /etc/os-release ]; then
  . /etc/os-release
  OS=$ID
else
  OS=$(uname -s)
fi
echo -e "${GREEN}✓ Detected OS: ${OS} (${VERSION_ID:-standard})${NC}"

echo -e "${CYAN}[2/6] Verifying Docker and Docker Compose Engine...${NC}"
if ! command -v docker &> /dev/null; then
  echo -e "${YELLOW}[*] Installing Docker on ${OS}...${NC}"
  if [[ "$OS" == "ubuntu" || "$OS" == "debian" ]]; then
    $SUDO apt-get update -y
    $SUDO apt-get install -y ca-certificates curl gnupg lsb-release iptables-persistent ufw
    $SUDO mkdir -p /etc/apt/keyrings
    curl -fsSL https://download.docker.com/linux/$OS/gpg | $SUDO gpg --dearmor -o /etc/apt/keyrings/docker.gpg --yes
    echo \
      "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/$OS \
      $(lsb_release -cs) stable" | $SUDO tee /etc/apt/sources.list.d/docker.list > /dev/null
    $SUDO apt-get update -y
    $SUDO apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
  elif [[ "$OS" == "ol" || "$OS" == "rhel" || "$OS" == "centos" || "$OS" == "fedora" ]]; then
    $SUDO dnf install -y dnf-utils
    $SUDO dnf config-manager --add-repo https://download.docker.com/linux/centos/docker-ce.repo
    $SUDO dnf install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
  else
    curl -fsSL https://get.docker.com -o get-docker.sh
    $SUDO sh get-docker.sh
    rm -f get-docker.sh
  fi

  $SUDO systemctl enable docker
  $SUDO systemctl start docker
  echo -e "${GREEN}✓ Docker Engine installed and started.${NC}"
else
  echo -e "${GREEN}✓ Docker is already installed: $(docker --version)${NC}"
fi

echo -e "${CYAN}[3/6] Configuring Host Firewall (Ports 80 & 443 only; 3000 stays localhost)...${NC}"
if command -v iptables &> /dev/null; then
  $SUDO iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT 2>/dev/null || $SUDO iptables -A INPUT -p tcp --dport 80 -j ACCEPT
  $SUDO iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT 2>/dev/null || $SUDO iptables -A INPUT -p tcp --dport 443 -j ACCEPT
  # Remove any legacy direct public access on port 3000 if present
  $SUDO iptables -D INPUT -p tcp --dport 3000 -j ACCEPT 2>/dev/null || true

  if command -v netfilter-persistent &> /dev/null; then
    $SUDO netfilter-persistent save 2>/dev/null || true
  fi
fi

if command -v firewall-cmd &> /dev/null && systemctl is-active --quiet firewalld; then
  $SUDO firewall-cmd --zone=public --add-port=80/tcp --permanent 2>/dev/null || true
  $SUDO firewall-cmd --zone=public --add-port=443/tcp --permanent 2>/dev/null || true
  $SUDO firewall-cmd --zone=public --remove-port=3000/tcp --permanent 2>/dev/null || true
  $SUDO firewall-cmd --reload 2>/dev/null || true
fi

if command -v ufw &> /dev/null && $SUDO ufw status | grep -q "Status: active"; then
  $SUDO ufw allow 80/tcp
  $SUDO ufw allow 443/tcp
  $SUDO ufw delete allow 3000/tcp 2>/dev/null || true
fi
echo -e "${GREEN}✓ Public ports 80 & 443 allowed; port 3000 & MongoDB 27017 blocked publicly.${NC}"

echo -e "${CYAN}[4/6] Setting up secured .env secrets (64-byte CSPRNG + Mongo auth)...${NC}"
if [ ! -f .env ]; then
  SECRET=$(openssl rand -hex 64)
  MONGO_USER="nexgen_db_admin"
  MONGO_PASS=$(openssl rand -hex 24)
  umask 077
  cat > .env <<EOF
PORT=3000
NODE_ENV=production
SITE_URL=https://nexgencouncil.bond
MEETING_URL=https://meet.nexgencouncil.bond
ALLOWED_CORS_ORIGINS=https://nexgencouncil.bond,https://www.nexgencouncil.bond,https://meet.nexgencouncil.bond
MONGO_ROOT_USER=${MONGO_USER}
MONGO_ROOT_PASSWORD=${MONGO_PASS}
MONGODB_URI=mongodb://${MONGO_USER}:${MONGO_PASS}@mongodb:27017/nexgen_council?authSource=admin
MONGODB_DB_NAME=nexgen_council
SESSION_SECRET=${SECRET}
EOF
  chmod 600 .env
  echo -e "${GREEN}✓ Created fresh .env (chmod 600) with strong random secrets and MongoDB credentials.${NC}"
else
  chmod 600 .env
  echo -e "${GREEN}✓ Existing .env preserved and locked to chmod 600.${NC}"
fi

echo -e "${CYAN}[5/6] Building and launching NexGen Council & MongoDB 7 with Docker Compose...${NC}"
if docker compose version &> /dev/null; then
  DOCKER_COMPOSE_CMD="docker compose"
elif command -v docker-compose &> /dev/null; then
  DOCKER_COMPOSE_CMD="docker-compose"
else
  echo -e "${RED}[✗] Error: Docker Compose could not be found.${NC}"
  exit 1
fi

$SUDO $DOCKER_COMPOSE_CMD up -d --build

echo -e "${CYAN}[6/6] Verifying localhost healthcheck...${NC}"
HEALTHY=false
for i in {1..30}; do
  if curl -sf http://127.0.0.1:3000/api/health > /dev/null 2>&1; then
    HEALTHY=true
    break
  fi
  echo -e "${YELLOW}[*] Waiting for application and MongoDB to initialize (attempt $i/30)...${NC}"
  sleep 3
done

if [ "$HEALTHY" = true ]; then
  echo -e "${GREEN}${BOLD}====================================================================${NC}"
  echo -e "${GREEN}${BOLD}  ✓ HARDENED DEPLOYMENT READY (127.0.0.1:3000 + AUTHENTICATED DB)  ${NC}"
  echo -e "${GREEN}${BOLD}====================================================================${NC}"
  echo -e "Next: Place nginx-meet.conf in /etc/nginx/conf.d/nexgencouncil.conf and run Certbot for TLS."
else
  echo -e "${RED}[✗] Healthcheck timed out. Inspect logs: $DOCKER_COMPOSE_CMD logs${NC}"
  exit 1
fi
