type WorkersAI = {
  run: (
    model: string,
    input: Record<string, unknown>
  ) => Promise<ReadableStream<Uint8Array> | ArrayBuffer | Uint8Array | { image?: string | ArrayBuffer | Uint8Array }>;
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

  const width = Number.isInteger(body.width) && Number(body.width) >= 256 && Number(body.width) <= 1920 && Number(body.width) % 16 === 0 ? Number(body.width) : 1024;
  const height = Number.isInteger(body.height) && Number(body.height) >= 256 && Number(body.height) <= 1920 && Number(body.height) % 16 === 0 ? Number(body.height) : 1280;
  const prompt = body.prompt.trim() + "\n\nPRODUCTION ART DIRECTION: Create a polished, premium, campaign-ready advertising visual. Use a deliberate focal point, clear visual hierarchy, balanced asymmetry, refined lighting, realistic material detail, carefully controlled navy blue (#102B55), blue (#174B91) and gold (#E4B449) accents where appropriate, clean negative space and precise edge detail. Compose specifically for the requested canvas dimensions; keep the subject clear and well inside safe margins. Avoid generic stock-photo styling, clutter, random grids, distorted objects, fake product details, fake interfaces and visual noise. Render no readable text, letters, numbers, captions, logos, watermarks or pseudo-typography. Leave intentional clean space for accurate editable text overlays to be added separately.";
  if (prompt.length > 4000) {
    return json({ error: "The image description is too long. Please shorten it and try again." }, 400);
  }

  try {
    const result = await env.AI.run("@cf/black-forest-labs/flux-1-schnell", {
      prompt,
      steps: 4,
      width,
      height,
    });

    let imageBytes: Uint8Array | null = null;
    if (result instanceof ReadableStream) {
      imageBytes = new Uint8Array(await new Response(result).arrayBuffer());
    } else if (result instanceof ArrayBuffer) {
      imageBytes = new Uint8Array(result);
    } else if (result instanceof Uint8Array) {
      imageBytes = result;
    } else if (result && typeof result === "object" && "image" in result) {
      const image = result.image;
      if (image instanceof ArrayBuffer) imageBytes = new Uint8Array(image);
      else if (image instanceof Uint8Array) imageBytes = image;
      else if (typeof image === "string" && image) {
        return json({ imageData: image, mimeType: "image/png" });
      }
    }
    if (!imageBytes?.length) {
      return json({ error: "The image model returned no usable image data. Please try again." }, 502);
    }
    let binary = "";
    const chunkSize = 0x8000;
    for (let offset = 0; offset < imageBytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...imageBytes.subarray(offset, offset + chunkSize));
    }
    return json({
      imageData: btoa(binary),
      mimeType: "image/png",
    });
  } catch (error) {
    console.error("DAVImth image generation failed", error);
    const hostname = new URL(request.url).hostname;
    const isPreviewHost =
      hostname === "feature-public-knowledge-seo.davimth-ai.pages.dev" ||
      hostname === "22b2a8ae.davimth-ai.pages.dev" ||
      hostname === "0f225e9e.davimth-ai.pages.dev";
    const rawDetail = error instanceof Error ? error.message : String(error);
    const safeDetail = rawDetail
      .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
      .replace(/(api[_-]?key|token|secret)(\s*[:=]\s*)\S+/gi, "$1$2[redacted]")
      .replace(/https?:\/\/[^\s]+/gi, "[provider URL]")
      .slice(0, 240);
    return json({
      error: isPreviewHost && safeDetail
        ? "Preview diagnostic: " + safeDetail
        : "The image service could not complete this request. Please try again shortly.",
    }, 503);
  }
}
