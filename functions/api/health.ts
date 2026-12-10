type Env = { AI?: { run?: unknown } };

export async function onRequestGet(context: { env: Env }) {
  const hasAI = typeof context.env.AI?.run === "function";
  return new Response(JSON.stringify({
    ok: true,
    service: "DAVImth Pages Functions",
    aiBinding: hasAI,
    checkedAt: new Date().toISOString(),
  }), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
