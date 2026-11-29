// Runs DAVImth chat through the Cloudflare Workers AI binding in Pages Functions.
type ChatMessage = { role: 'user' | 'assistant'; content: string };
type ChatImage = { data: string; mimeType: string };

type WorkersAI = {
  run: (model: string, input: Record<string, unknown>) => Promise<{
    response?: string;
    result?: string;
  }>;
};

type Env = { AI?: WorkersAI };

const SYSTEM_PROMPT = "You are DAVImth, a high-capability, globally minded AI assistant. Understand the user's intent and constraints before answering. For complex tasks, reason carefully, check calculations and consistency, and review your answer for errors. Give direct, practical, well-structured answers at the user's level. Be creative without inventing facts. Clearly distinguish verified facts, assumptions, estimates, and uncertainty. Never claim to have browsed, executed code, changed an account, or completed an external action unless a tool actually confirms it. Respect privacy, safety, law, and user permissions.";

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export async function onRequestPost(context: { request: Request; env: Env }) {
  const { request, env } = context;

  if (!env.AI || typeof env.AI.run !== "function") {
    return json({ error: "DAVImth AI is not connected yet. The Cloudflare Workers AI binding must be enabled for this preview." }, 503);
  }

  const length = Number(request.headers.get("content-length") || 0);
  if (length > 12_000_000) return json({ error: "This message is too large. Please reduce the attachments and try again." }, 413);

  let body: { messages?: unknown; images?: unknown };
  try {
    body = await request.json() as { messages?: unknown; images?: unknown };
  } catch {
    return json({ error: "The chat request was not valid JSON." }, 400);
  }

  if (!Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > 12) {
    return json({ error: "Send between 1 and 12 conversation messages." }, 400);
  }

  const messages: Array<{ role: "user" | "assistant" | "system"; content: string | Array<Record<string, unknown>> }> = [
    { role: "system", content: SYSTEM_PROMPT },
  ];

  for (const item of body.messages) {
    if (!item || typeof item !== "object") return json({ error: "A chat message is invalid." }, 400);
    const candidate = item as { role?: unknown; content?: unknown };
    if ((candidate.role !== "user" && candidate.role !== "assistant")
      || typeof candidate.content !== "string"
      || !candidate.content.trim()
      || candidate.content.length > 16_000) {
      return json({ error: "A message has invalid content or role." }, 400);
    }
    messages.push({ role: candidate.role, content: candidate.content.trim() });
  }

  if (messages[messages.length - 1].role !== "user") {
    return json({ error: "The latest message must come from the user." }, 400);
  }

  const images: ChatImage[] = [];
  if (body.images !== undefined) {
    if (!Array.isArray(body.images) || body.images.length > 5) {
      return json({ error: "Attach up to five images per message." }, 400);
    }
    for (const item of body.images) {
      if (!item || typeof item !== "object") return json({ error: "An image attachment is invalid." }, 400);
      const candidate = item as { data?: unknown; mimeType?: unknown };
      if (typeof candidate.data !== "string" || candidate.data.length > 8_000_000
        || typeof candidate.mimeType !== "string"
        || !["image/jpeg", "image/png", "image/webp"].includes(candidate.mimeType)) {
        return json({ error: "Images must be JPEG, PNG or WebP and within the size limit." }, 400);
      }
      images.push({ data: candidate.data, mimeType: candidate.mimeType });
    }
  }

  if (images.length) {
    const last = messages[messages.length - 1];
    const text = typeof last.content === "string" ? last.content : "";
    last.content = [
      { type: "text", text },
      ...images.map(image => ({
        type: "image_url",
        image_url: { url: `data:${image.mimeType};base64,${image.data}` },
      })),
    ];
  }

  try {
    const model = images.length
      ? "@cf/meta/llama-3.2-11b-vision-instruct"
      : "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

    const result = await env.AI.run(model, {
      messages,
      max_tokens: 900,
      temperature: 0.55,
    });

    const reply = result.response || result.result;
    if (typeof reply !== "string" || !reply.trim()) {
      return json({ error: "The AI model returned an empty response. Please try again." }, 502);
    }

    return json({ reply });
  } catch (error) {
    console.error("DAVImth Workers AI request failed", error);
    return json({ error: "DAVImth could not complete that response. Please try again shortly." }, 503);
  }
}
