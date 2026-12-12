#!/usr/bin/env sh
# Build and run the server locally with just a JDK 21: http://localhost:8080
set -e
cd "$(dirname "$0")/server"
rm -rf out && mkdir out
javac --release 21 -d out $(find src/main/java -name '*.java')
cp -r src/main/resources/* out/
exec java -cp out com.highwayrush.Main
