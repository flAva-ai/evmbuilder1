# Anchor build server (optional)

Flava can compile an Anchor program for the person using it, so they don't need Rust installed. Vercel can't run the
Solana toolchain, so this small server does it. You host it; Flava calls it.

## Read this first

Building a Rust project runs code from that project (build scripts, macros) on your machine. People can send
anything. Run this **only inside a disposable container or VM** with:

- no secrets, no cloud credentials, no access to your other systems (block outbound access to private networks),
- CPU, memory, disk and time limits (the server stops a build after 15 minutes and runs at most 2 at once),
- the access token below kept private.

Flava limits who can start a build (signed-in accounts only, monthly quota) and which files are accepted
(`Anchor.toml`, `Cargo.toml`, `Cargo.lock`, `programs/<name>/src/**.rs`). That does not make the code itself safe.

## Run it

    cd builder
    docker build -t flava-builder .
    docker run -p 8787:8787 -e BUILDER_TOKEN="$(openssl rand -base64 36)" --memory 4g --cpus 2 flava-builder

Put it behind HTTPS (a reverse proxy or your host's load balancer), then set in Vercel:

    ANCHOR_BUILDER_URL=https://builder.example.com
    ANCHOR_BUILDER_TOKEN=<the same token>

The address must be a public https address. Without these two settings the Build button doesn't appear.

## Protocol

- `POST /builds` with `{files:[{path,content}]}` → `202 {id}` (`503` when busy)
- `GET /builds/:id` → `{status: queued|running|done|failed, log, so?, soName?, idl?}` (`so` is base64)
- Every request carries `Authorization: Bearer <token>`.

## What has and hasn't been tested

The server and Flava's side were tested end to end with a stand-in `anchor` command that writes a fake `.so`.
A real `anchor build` has not been run through this server, and the Dockerfile has not been built. Try one build
yourself before announcing the feature.
