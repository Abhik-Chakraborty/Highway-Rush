#!/usr/bin/env sh
# Build and run the server locally with Node.js 20+: http://localhost:8080
set -e
cd "$(dirname "$0")"
npm install
npm run build
exec npm start
