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

function hasImage(result: { image?: string } | null | undefined): result is { image: string } {
  return typeof result?.image === "string" && result.image.trim().length > 0;
}

function detectImageMimeType(base64: string): string {
  if (base64.startsWith("iVBORw0KGgo")) return "image/png";
  if (base64.startsWith("UklGR")) return "image/webp";
  return "image/jpeg";
}

export async function onRequestPost(context: { request: Request; env: Env }) {
  const { request, env } = context;

  if (!env.AI || typeof env.AI.run !== "function") {
    return json({ error: "Image generation is not enabled for this deployment. The Cloudflare Workers AI binding is required." }, 503);
  }

  let body: { prompt?: unknown; referenceImage?: unknown; referenceMimeType?: unknown };
  try {
    body = await request.json() as { prompt?: unknown; referenceImage?: unknown; referenceMimeType?: unknown };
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

  // Optional reference-image editing. Accept only bounded, explicitly typed image data.
  let referenceBlob: Blob | null = null;
  if (body.referenceImage !== undefined) {
    if (typeof body.referenceImage !== "string" || body.referenceImage.length > 7_000_000) {
      return json({ error: "The reference image is too large. Please use an image under 5 MB." }, 413);
    }
    const mimeType = typeof body.referenceMimeType === "string" ? body.referenceMimeType : "";
    if (!["image/png", "image/jpeg", "image/webp"].includes(mimeType)) {
      return json({ error: "Use a PNG, JPEG or WebP reference image." }, 400);
    }
    try {
      const binary = atob(body.referenceImage);
      if (binary.length > 5 * 1024 * 1024) return json({ error: "The reference image must be 5 MB or smaller." }, 413);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
      referenceBlob = new Blob([bytes], { type: mimeType });
    } catch {
      return json({ error: "The reference image could not be read. Please choose it again." }, 400);
    }
  }

  // DAVIMTH Vision routing: FLUX.2 Klein 4B supports text generation and image editing.
  // Cloudflare requires multipart input for FLUX.2 Klein, including text-only generation.
  try {
    const form = new FormData();
    form.set("prompt", prompt);
    form.set("width", "1024");
    form.set("height", "1024");
    if (referenceBlob) form.set("input_image_0", referenceBlob, "reference-image");
    const serialized = new Response(form);
    const contentType = serialized.headers.get("content-type");
    if (!serialized.body || !contentType) throw new Error("Could not prepare FLUX.2 multipart input.");

    const result = await env.AI.run("@cf/black-forest-labs/flux-2-klein-4b", {
      multipart: {
        body: serialized.body,
        contentType,
      },
    });

    if (hasImage(result)) {
      return json({ imageData: result.image, mimeType: detectImageMimeType(result.image), engine: "FLUX.2 Klein 4B" });
    }
    console.warn("DAVIMTH Vision primary model returned no image; trying the fallback model.");
  } catch (error) {
    console.warn("DAVIMTH Vision primary model unavailable; trying the fallback model.", error);
  }

  // Do not silently turn an edit request into unrelated text-to-image output.
  // FLUX.1 Schnell does not accept reference images.
  if (referenceBlob) {
    return json({ error: "Reference-image editing is temporarily unavailable. Your original image has not been changed; please try again shortly." }, 503);
  }

  // Fallback only runs when the primary model fails; it does not create extra
  // candidates during a normal request or silently multiply generation usage.
  try {
    const fallback = await env.AI.run("@cf/black-forest-labs/flux-1-schnell", {
      prompt,
      steps: 4,
    });

    if (!hasImage(fallback)) {
      console.error("DAVIMTH Vision fallback model returned no image data.");
      return json({ error: "The image models returned no usable image. Please try again." }, 502);
    }

    return json({ imageData: fallback.image, mimeType: detectImageMimeType(fallback.image), engine: "FLUX.1 Schnell (fallback)" });
  } catch (error) {
    console.error("DAVIMTH Vision image generation failed on both models.", error);
    return json({ error: "The image service could not complete this request. Please try again shortly." }, 503);
  }
}
