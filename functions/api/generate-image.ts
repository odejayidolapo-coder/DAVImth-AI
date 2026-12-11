type WorkersAI = {
  run: (model: string, input: Record<string, unknown>) => Promise<{
    image?: string;
  }>;
};

type Env = { AI?: WorkersAI };

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function safeReason(error: unknown): string {
  const message = error instanceof Error ? error.message : "The provider request failed.";
  return message
    .replace(/Bearer\\s+\\S+/gi, "Bearer [redacted]")
    .replace(/key[=: ]+[^\\s,;]+/gi, "key=[redacted]")
    .replace(/[\\r\\n]+/g, " ")
    .slice(0, 180);
}

export async function onRequestPost(context: { request: Request; env: Env }) {
  const { request, env } = context;
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 16_000) {
    return json({ error: "The image request is too large. Please shorten the prompt." }, 413);
  }

  let body: { prompt?: unknown };
  try {
    body = await request.json() as { prompt?: unknown };
  } catch {
    return json({ error: "The image request was not valid JSON." }, 400);
  }

  if (typeof body.prompt !== "string" || body.prompt.trim().length < 5 || body.prompt.trim().length > 1200) {
    return json({ error: "Describe the image in 5 to 1,200 characters." }, 400);
  }

  if (!env.AI || typeof env.AI.run !== "function") {
    return json({
      error: "Image generation is not available because the Cloudflare AI binding is not connected.",
      diagnostics: [{ provider: "Cloudflare Workers AI", status: "not_configured" }],
    }, 503);
  }

  const prompt = body.prompt.trim();
  const attempts = [
    { model: "@cf/black-forest-labs/flux-1-schnell", label: "FLUX.1 Schnell", input: { prompt, steps: 4 } },
    { model: "@cf/bytedance/stable-diffusion-xl-lightning", label: "SDXL Lightning", input: { prompt, num_steps: 4 } },
  ];
  const diagnostics: Array<{ provider: string; status: string; reason?: string }> = [];

  for (const attempt of attempts) {
    try {
      const result = await env.AI.run(attempt.model, attempt.input);
      if (typeof result?.image === "string" && result.image.length > 100) {
        return json({
          imageData: result.image,
          mimeType: "image/jpeg",
          provider: attempt.label,
        });
      }
      diagnostics.push({ provider: attempt.label, status: "empty_response", reason: "The model returned no image data." });
    } catch (error) {
      diagnostics.push({ provider: attempt.label, status: "failed", reason: safeReason(error) });
    }
  }

  console.error("DAVIMTH image providers unavailable", diagnostics);
  return json({
    error: "Image creation is temporarily unavailable. Your daily free image was not used. Please try again later.",
    diagnostics,
  }, 503);
}
