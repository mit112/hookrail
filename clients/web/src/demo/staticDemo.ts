// Static demo mode (VITE_STATIC_DEMO=1): answers the dashboard's API calls from
// a captured snapshot of a real run (src/demo/snapshot.json, written by
// scripts/capture-demo-snapshot.mjs), so the SPA can be hosted on a static site
// with no backend. Reads mirror the admin API's filters and 50-row pages; every
// write is refused, as for a viewer.
import snapshot from "./snapshot.json";

interface Snapshot {
  captured_at: string;
  endpoints: Array<{ id: string }>;
  subscriptions: Array<{ id: string; endpoint_id: string; topic_pattern: string }>;
  deliveries: Array<Record<string, unknown> & { id: string }>;
  dlq: Array<{ delivery_id: string; endpoint_id?: string; replayed_at?: string }>;
  timelines: Record<string, unknown>;
}

const data = snapshot as Snapshot;
const PAGE = 50;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function problem(status: number, title: string, detail: string): Response {
  return json({ title, status, detail }, status);
}

// page slices a filtered list the way the API does, with an opaque offset cursor.
function page<T>(items: T[], q: URLSearchParams): Response {
  const start = Number(q.get("cursor") ?? 0) || 0;
  const end = start + PAGE;
  return json({ items: items.slice(start, end), next_cursor: end < items.length ? String(end) : "" });
}

// Delivery rows carry no topic, so a topic filter keeps deliveries to an endpoint
// with a subscription that takes that topic. Same rule as store.MatchTopic: exact,
// "*" for everything, or a trailing ".*" prefix glob.
function matchTopic(pattern: string, topic: string): boolean {
  if (pattern === "*") return true;
  if (pattern.endsWith(".*")) return topic.startsWith(pattern.slice(0, -1));
  return pattern !== "" && pattern === topic;
}

function endpointTakesTopic(endpointId: string, topic: string): boolean {
  return data.subscriptions.some((s) => s.endpoint_id === endpointId && matchTopic(s.topic_pattern, topic));
}

function byId<T extends { id: string }>(items: T[], id: string): Response {
  const hit = items.find((i) => i.id === id);
  return hit ? json(hit) : problem(404, "Not Found", "Not in this snapshot.");
}

export function route(method: string, url: URL): Response {
  const q = url.searchParams;
  const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const [root, coll, id] = parts;

  if (method !== "GET") {
    if (url.pathname === "/api/demo-login" || url.pathname === "/api/logout") return new Response(null, { status: 204 });
    return problem(403, "Forbidden", "This is a read-only snapshot; write actions are disabled.");
  }
  if (url.pathname === "/api/public-config") return json({ demo: true });
  if (url.pathname === "/api/session") return json({ authenticated: true, role: "viewer", username: "demo" });
  if (root !== "v1" || parts.length > 3) return problem(404, "Not Found", "Unknown path.");

  switch (coll) {
    case "endpoints":
      return id ? byId(data.endpoints, id) : page(data.endpoints, q);
    case "subscriptions": {
      if (id) return byId(data.subscriptions, id);
      const ep = q.get("endpoint_id");
      return page(ep ? data.subscriptions.filter((s) => s.endpoint_id === ep) : data.subscriptions, q);
    }
    case "deliveries": {
      if (id) {
        const t = data.timelines[id];
        return t ? json(t) : problem(404, "Not Found", "Not in this snapshot.");
      }
      const filters = ["state", "endpoint_id", "event_id"]
        .map((k) => [k, q.get(k)] as const)
        .filter((f): f is readonly [string, string] => !!f[1]);
      const topic = q.get("topic");
      return page(
        data.deliveries.filter(
          (d) => filters.every(([k, v]) => d[k] === v) && (!topic || endpointTakesTopic(String(d.endpoint_id), topic)),
        ),
        q,
      );
    }
    case "dlq": {
      if (id) return problem(404, "Not Found", "Unknown path.");
      const ep = q.get("endpoint_id");
      const replayed = q.get("replayed");
      return page(
        data.dlq.filter(
          (r) =>
            (!ep || r.endpoint_id === ep) &&
            (!replayed || (replayed === "true") === Boolean(r.replayed_at)),
        ),
        q,
      );
    }
    default:
      return problem(404, "Not Found", "Unknown path.");
  }
}

// installStaticDemo routes same-origin /api and /v1 requests to the snapshot.
export function installStaticDemo(): void {
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, window.location.origin);
    const ours = url.origin === window.location.origin && /^\/(api|v1)\//.test(url.pathname);
    if (!ours) return realFetch(input, init);
    return route((init?.method ?? "GET").toUpperCase(), url);
  };
}
