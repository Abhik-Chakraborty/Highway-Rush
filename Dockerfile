# ---- build: compile the server with the JDK only (no external libraries) ----
FROM eclipse-temurin:21-jdk AS build
WORKDIR /src
COPY server/src ./src
RUN mkdir -p out \
 && javac --release 21 -d out $(find src/main/java -name '*.java') \
 && cp -r src/main/resources/* out/ \
 && jar --create --file /src/highway-rush.jar --main-class com.highwayrush.Main -C out .

# ---- run ----
FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /src/highway-rush.jar /app/highway-rush.jar
RUN useradd --system --uid 10001 rush
USER rush
ENV PORT=8080
EXPOSE 8080
CMD ["java", "-XX:MaxRAMPercentage=75", "-jar", "/app/highway-rush.jar"]
