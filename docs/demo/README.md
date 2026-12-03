# Demo

A short loop of the admin dashboard delivering webhooks live — events landing,
transient failures retrying with backoff, and exhausted retries collecting in the
dead-letter queue.

![Hookrail dashboard delivering webhooks live](hookrail-demo.gif)

- **[▶ 50-second walkthrough](https://mit112.github.io/hookrail/hookrail-demo.mp4)**
  ([`hookrail-demo.mp4`](hookrail-demo.mp4)): the live overview, the retry path and
  one delivery's attempt timeline, the dead-letter queue, and the endpoints.
- **[Read-only demo](https://mit112.github.io/hookrail/)**: the real dashboard
  serving a snapshot of a quickstart run, hosted on GitHub Pages with no backend.

## How they are made

Both come from the [quickstart](#see-it-yourself) stack after it has produced 10+
minutes of traffic, so retries and dead letters are present. From `clients/web`:

```bash
node scripts/record-demo.mjs            # → docs/demo/hookrail-demo.mp4 (Playwright + ffmpeg)
node scripts/capture-demo-snapshot.mjs  # → src/demo/snapshot.json
```

The static demo is the normal SPA built with `VITE_STATIC_DEMO=1`: it answers the
dashboard's API calls from `src/demo/snapshot.json` in the browser and refuses
every write. `.github/workflows/demo-pages.yml` builds and publishes it, with the
recording, on every push to `main` that touches `clients/web` or `docs/demo`.

The GIF is the first ~15 seconds of the recording:

```bash
ffmpeg -ss 0 -t 15 -i docs/demo/hookrail-demo.mp4 \
  -filter_complex "fps=12,scale=900:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3" \
  -y docs/demo/hookrail-demo.gif
```

## See it yourself

To watch the dashboard live — succeeded deliveries, scheduled retries climbing, and
dead letters accumulating — run the quickstart and open <http://localhost:8085>:

```bash
export HOOKRAIL_MASTER_KEY=$(openssl rand -hex 32)
docker compose -f deploy/compose/quickstart.yml up -d
```

It auto-logs you in as a read-only viewer, and a built-in seeder continuously
produces traffic across a healthy, a flaky, and a dead endpoint.
