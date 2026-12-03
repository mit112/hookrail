import { describe, expect, it, vi } from "vitest";

vi.mock("./snapshot.json", () => ({
  default: {
    captured_at: "2026-01-01T00:00:00Z",
    endpoints: [{ id: "ep-orders" }, { id: "ep-retry" }],
    subscriptions: [
      { id: "s1", endpoint_id: "ep-orders", topic_pattern: "demo.orders.*" },
      { id: "s2", endpoint_id: "ep-retry", topic_pattern: "demo.retry.sync" },
    ],
    deliveries: [
      ...Array.from({ length: 55 }, (_, i) => ({ id: `ok-${i}`, event_id: `ev-${i}`, endpoint_id: "ep-orders", state: "succeeded" })),
      { id: "dead-1", event_id: "ev-dead", endpoint_id: "ep-retry", state: "dead_lettered" },
    ],
    dlq: [
      { delivery_id: "dead-1", endpoint_id: "ep-retry", final_error: "500", dead_at: "t" },
      { delivery_id: "dead-0", endpoint_id: "ep-retry", final_error: "500", dead_at: "t", replayed_at: "t2" },
    ],
    timelines: { "dead-1": { delivery_id: "dead-1", state: "dead_lettered", attempts_truncated: false, attempts: [] } },
  },
}));

const { route } = await import("./staticDemo");

const get = async (path: string) => {
  const res = route("GET", new URL(path, "https://demo.test"));
  return { status: res.status, body: await res.json() };
};
const ids = (b: { items: Array<{ id?: string; delivery_id?: string }> }) => b.items.map((i) => i.id ?? i.delivery_id);

describe("static demo routes", () => {
  it("presents a viewer session in demo mode", async () => {
    expect((await get("/api/public-config")).body).toEqual({ demo: true });
    expect((await get("/api/session")).body).toMatchObject({ authenticated: true, role: "viewer" });
  });

  it("refuses every write", async () => {
    for (const [m, p] of [["POST", "/v1/endpoints"], ["PATCH", "/v1/endpoints/ep-orders"], ["DELETE", "/v1/subscriptions/s1"], ["POST", "/v1/dlq/dead-1/replay"], ["POST", "/api/test-event"]]) {
      expect(route(m!, new URL(p!, "https://demo.test")).status).toBe(403);
    }
  });

  it("pages deliveries 50 at a time with a working cursor", async () => {
    const first = await get("/v1/deliveries");
    expect(first.body.items).toHaveLength(50);
    expect(first.body.next_cursor).toBe("50");
    const second = await get("/v1/deliveries?cursor=50");
    expect(second.body.items).toHaveLength(6);
    expect(second.body.next_cursor).toBe("");
  });

  it("filters deliveries by state, event, and topic pattern", async () => {
    expect(ids((await get("/v1/deliveries?state=dead_lettered")).body)).toEqual(["dead-1"]);
    expect(ids((await get("/v1/deliveries?event_id=ev-3")).body)).toEqual(["ok-3"]);
    // demo.orders.* takes deeper topics; demo.retry.sync is exact only.
    expect((await get("/v1/deliveries?topic=demo.orders.created&cursor=50")).body.items).toHaveLength(5);
    expect(ids((await get("/v1/deliveries?topic=demo.retry.sync")).body)).toEqual(["dead-1"]);
    expect((await get("/v1/deliveries?topic=demo.retry.other")).body.items).toEqual([]);
  });

  it("serves captured timelines and 404s the rest", async () => {
    expect((await get("/v1/deliveries/dead-1")).body.state).toBe("dead_lettered");
    expect((await get("/v1/deliveries/ok-1")).status).toBe(404);
  });

  it("filters the DLQ by replayed", async () => {
    expect(ids((await get("/v1/dlq?replayed=true")).body)).toEqual(["dead-0"]);
    expect(ids((await get("/v1/dlq?replayed=false")).body)).toEqual(["dead-1"]);
  });
});
