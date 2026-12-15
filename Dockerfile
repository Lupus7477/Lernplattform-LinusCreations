# Lernpfad-Server im Container.
#   docker compose up -d --build
#   docker compose logs     → Einrichtungslink und Zertifikats-Fingerabdruck
# Daten (Datenbank, KI-Modell ~2,7 GB, Zertifikat) liegen im Volume /data.

# Fest gepinnt: Jede neue Version des Basis-Images macht den Cache ungültig, dann baut llama.cpp (~5 min) neu.
# Bewusst aktualisieren (Rust-Version und Digest zusammen), dieselbe Zeile steht im test-Job von .github/workflows/deploy.yml.
FROM rust:1.100.0-trixie@sha256:e84068000361bf3d4a5ba2b7647f62893528b1eb9f847d7a23b493f5ce8ea254 AS chef
RUN apt-get update && apt-get install -y --no-install-recommends \
      cmake clang libclang-dev libvulkan-dev glslc spirv-headers \
    && rm -rf /var/lib/apt/lists/* \
    && cargo install cargo-chef --locked
WORKDIR /src

# Nur die Abhängigkeiten (u. a. llama.cpp mit Vulkan) als eigene Schicht bauen:
# Solange Cargo.toml/Cargo.lock gleich bleiben, kommt sie aus dem Cache.
FROM chef AS plan
COPY . .
RUN cargo chef prepare --recipe-path recipe.json

FROM chef AS deps
COPY --from=plan /src/recipe.json .
# Das Gerüst von cargo-chef hat leere Quelldateien: jede Abhängigkeit wirkt „unused“. Die Warnungen sind dort sinnlos.
RUN CARGO_BUILD_WARNINGS=allow cargo chef cook --release -p lernpfad-server --recipe-path recipe.json

# Eigene Stufe, damit der Cache-Warmhalter in deploy.yml nur sie neu baut und dabei deps aus dem Cache lädt
FROM deps AS build
# Nur was Rust braucht (src-tauri gehört zum Workspace): Änderungen an web/ oder Doku bauen den Server nicht neu
COPY Cargo.toml Cargo.lock ./
COPY core core
COPY server server
COPY src-tauri src-tauri
# Die Tests laufen parallel im test-Job des Workflows; ausgerollt wird nur, wenn alle Jobs grün sind.
RUN cargo build --release -p lernpfad-server

FROM debian:trixie-slim
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      ca-certificates libvulkan1 mesa-vulkan-drivers libgomp1 tzdata \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --home /data lernpfad \
    && mkdir -p /data && chown lernpfad:lernpfad /data
# Tagesgrenzen (Streak, Tagesziel, Kalender) in deutscher Zeit statt UTC; ändern über TZ in compose.yaml
ENV TZ=Europe/Berlin
COPY --from=build /src/target/release/lernpfad-server /usr/local/bin/lernpfad-server
COPY web /app/web
USER lernpfad
VOLUME /data
EXPOSE 8443
# Der Port öffnet erst, wenn Datenbank und Migrationen bereit sind. `compose up --wait` (deploy.sh) wartet darauf.
# Anderer Port per --bind? Dann in compose.override.yaml `healthcheck:` anpassen.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD ["bash", "-c", ": > /dev/tcp/127.0.0.1/8443"]
ENTRYPOINT ["lernpfad-server", "--data", "/data", "--web", "/app/web"]
