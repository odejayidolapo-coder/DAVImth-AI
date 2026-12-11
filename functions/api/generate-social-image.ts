type WorkersAI = {
  run: (
    model: string,
    input: Record<string, unknown>
  ) => Promise<{ image?: string }>;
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

export async function onRequestPost(context: { request: Request; env: Env }) {
  const { request, env } = context;

  if (!env.AI || typeof env.AI.run !== "function") {
    return json({ error: "Image generation is not enabled for this deployment. The Cloudflare Workers AI binding is required." }, 503);
  }

  let body: { prompt?: unknown };
  try {
    body = await request.json() as { prompt?: unknown };
  } catch {
    return json({ error: "The image request was not valid JSON." }, 400);
  }

  if (typeof body.prompt !== "string" || !body.prompt.trim()) {
    return json({ error: "Describe the image you want to create." }, 400);
  }

  const prompt = body.prompt.trim();
  if (prompt.length > 2048) {
    return json({ error: "The image description is too long. Please shorten the concept and try again." }, 400);
  }

  try {
    // FLUX.1 schnell accepts only prompt and steps. Do not send width,
    // height, seed, or other unsupported fields.
    const result = await env.AI.run("@cf/black-forest-labs/flux-1-schnell", {
      prompt,
      steps: 4,
    });

    if (!result || typeof result.image !== "string" || !result.image.trim()) {
      console.error("DAVImth Advert Studio image model returned no image data.");
      return json({ error: "The image model returned no usable image. Please try again." }, 502);
    }

    // FLUX.1 schnell returns base64-encoded JPEG image data.
    return json({ imageData: result.image, mimeType: "image/jpeg" });
  } catch (error) {
    console.error("DAVImth Advert Studio image generation failed", error);
    return json({ error: "The image service could not complete this request. Please try again shortly." }, 503);
  }
}
