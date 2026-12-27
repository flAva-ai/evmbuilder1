# Reference image. Untested here: pick a base image that has the Solana platform tools and the Anchor version your
# generated projects use (Flava writes the version into Anchor.toml), then add Node to run the server.
FROM solanafoundation/anchor:latest
USER root
RUN apt-get update && apt-get install -y --no-install-recommends nodejs && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY server.mjs .
# Run as an unprivileged user with no secrets in the environment.
RUN useradd -m builder
USER builder
ENV PORT=8787
EXPOSE 8787
CMD ["node", "server.mjs"]
