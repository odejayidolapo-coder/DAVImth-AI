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

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}) {
  const { request, env } = context;

  if (!env.AI || typeof env.AI.run !== "function") {
    return json({
      error: "Image generation is not enabled for this DAVImth deployment. The Cloudflare Workers AI binding is required.",
    }, 503);
  }

  let body: { prompt?: unknown; width?: unknown; height?: unknown };
  try {
    body = await request.json() as { prompt?: unknown; width?: unknown; height?: unknown };
  } catch {
    return json({ error: "The image request was not valid JSON." }, 400);
  }

  if (typeof body.prompt !== "string" || !body.prompt.trim()) {
    return json({ error: "Describe the image you want to create." }, 400);
  }

  const width = Number.isInteger(body.width) && Number(body.width) >= 256 && Number(body.width) <= 1920 ? Number(body.width) : 1080;
  const height = Number.isInteger(body.height) && Number(body.height) >= 256 && Number(body.height) <= 1920 ? Number(body.height) : 1350;
  const prompt = body.prompt.trim() + "\\n\\nPRODUCTION ART DIRECTION: Create a polished, premium, campaign-ready advertising visual. Use a deliberate focal point, clear visual hierarchy, balanced asymmetry, refined lighting, realistic material detail, carefully controlled navy blue (#102B55), blue (#174B91) and gold (#E4B449) accents where appropriate, clean negative space and precise edge detail. Compose specifically for the requested canvas dimensions; keep the subject clear and well inside safe margins. Avoid generic stock-photo styling, clutter, random grids, distorted objects, fake product details, fake interfaces and visual noise. Render no readable text, letters, numbers, captions, logos, watermarks or pseudo-typography. Leave intentional clean space for accurate editable text overlays to be added separately.";
  if (prompt.length > 4000) {
    return json({ error: "The image description is too long. Please shorten it and try again." }, 400);
  }

  try {
    const form = new FormData();
    form.set("prompt", prompt);
    form.set("width", String(width));
    form.set("height", String(height));
    const formResponse = new Response(form);
    const result = await env.AI.run("@cf/black-forest-labs/flux-2-klein-9b", {
      multipart: {
        body: formResponse.body,
        contentType: formResponse.headers.get("content-type") || "multipart/form-data",
      },
    });

    if (typeof result?.image !== "string" || !result.image) {
      return json({ error: "The image model did not return an image. Please try again." }, 502);
    }

    return json({
      imageData: result.image,
      mimeType: "image/jpeg",
    });
  } catch (error) {
    console.error("DAVImth image generation failed", error);
    return json({
      error: "The image service could not complete this request. Please try again shortly.",
    }, 503);
  }
}
