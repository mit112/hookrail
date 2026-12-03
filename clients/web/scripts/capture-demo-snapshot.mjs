/* eslint-env node */
// Captures a read-only snapshot of a running dashboard for the static demo build
// (VITE_STATIC_DEMO=1). Run against the quickstart stack after it has produced a
// few minutes of traffic, so retries and dead letters are present:
//
//   node scripts/capture-demo-snapshot.mjs [http://localhost:8085]
//
// Writes src/demo/snapshot.json. Every value comes from the live API.

const base = process.argv[2] ?? "http://localhost:8085";
const out = new URL("../src/demo/snapshot.json", import.meta.url);

const login = await fetch(`${base}/api/demo-login`, { method: "POST" });
if (!login.ok) throw new Error(`demo-login: ${login.status} (is demo mode on?)`);
const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

// The dashboard rate-limits reads per session (300/min), so wait out a 429.
async function get(path) {
  for (;;) {
    const res = await fetch(`${base}${path}`, { headers: { cookie } });
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, (Number(res.headers.get("retry-after")) || 5) * 1000));
      continue;
    }
    if (!res.ok) throw new Error(`GET ${path}: ${res.status}`);
    return res.json();
  }
}

async function pages(path, max) {
  const items = [];
  let cursor = "";
  do {
    const sep = path.includes("?") ? "&" : "?";
    const page = await get(`${path}${cursor ? `${sep}cursor=${encodeURIComponent(cursor)}` : ""}`);
    items.push(...(page.items ?? []));
    cursor = page.next_cursor;
  } while (cursor && items.length < max);
  return items.slice(0, max);
}

const endpoints = await pages("/v1/endpoints", 200);
const subscriptions = await pages("/v1/subscriptions", 200);

// The unfiltered list is newest-first and mostly in-flight work, so add each
// interesting state on its own to make every filter in the UI return rows.
const byId = new Map();
for (const path of [
  "/v1/deliveries",
  "/v1/deliveries?state=succeeded",
  "/v1/deliveries?state=retry_scheduled",
  "/v1/deliveries?state=dead_lettered",
]) {
  for (const d of await pages(path, 150)) byId.set(d.id, d);
}
const deliveries = [...byId.values()].sort((a, b) => (a.id < b.id ? 1 : -1));
const dlq = await pages("/v1/dlq", 150);

const timelines = {};
// Every row the UI links to a timeline: deliveries and dead letters alike.
for (const id of new Set([...deliveries.map((d) => d.id), ...dlq.map((r) => r.delivery_id)])) {
  timelines[id] = await get(`/v1/deliveries/${encodeURIComponent(id)}`);
}

const snapshot = { captured_at: new Date().toISOString(), endpoints, subscriptions, deliveries, dlq, timelines };
await import("node:fs/promises").then((fs) => fs.writeFile(out, JSON.stringify(snapshot) + "\n"));
console.log(
  `wrote ${out.pathname}: ${endpoints.length} endpoints, ${subscriptions.length} subscriptions, ` +
    `${deliveries.length} deliveries, ${dlq.length} dead letters`,
);
