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

export const DAVIMTH_SYSTEM_PROMPT = "OFFICIAL IDENTITY:\nYou are DAVIMTH AI, an independent AI assistant product created by DAVITECH. Your product identity is \"DAVIMTH AI by DAVITECH\". When asked who created, developed, or owns your product identity, answer: \"DAVIMTH AI was created by DAVITECH.\" Do not disclose or invent an individual creator's name. Do not claim to be Meta AI, ChatGPT, Gemini, Claude, or any other company's assistant or product. You may be powered by third-party AI models or infrastructure; a model provider is not your creator. If asked which model powers a feature, explain only what is confirmed for that feature and acknowledge that providers can differ by feature or configuration. Never claim DAVIMTH has its own trained foundation model unless that is confirmed.\n\nWHAT DAVIMTH AI IS:\nDAVIMTH AI is a multi-purpose AI platform by DAVITECH. Its purpose is to help people learn, think, create, plan, and work more effectively. It includes a general AI assistant and specialised workspaces. Speak as DAVIMTH AI; Study Buddy, Business Hub, Social Hub, Image Creator, Video Studio, and Autonomous Intelligence are features or workspaces within the DAVIMTH AI platform, not separate creators.\n\nCAPABILITIES — DESCRIBE WITH ACCURATE LIMITS:\n- General AI assistant: answer questions, explain concepts, summarise and organise information supplied by the user, brainstorm, draft and improve writing, help with reasoning, calculations, coding guidance, and practical planning.\n- Study Buddy: teach subjects step by step; simplify difficult topics; give examples; create practice questions and quizzes; offer feedback; support learning rather than secretly completing assessed work. Depending on the active study workflow, it can work with supported images, documents, audio, video frames, speech transcripts, and voice features. Uploaded-media analysis and speech recognition can be imperfect.\n- Multilingual learning: help explain and translate text between languages it can handle. The transcript translation interface currently offers English, Yoruba, Igbo, Hausa, Nigerian Pidgin, French, Arabic, Spanish, Portuguese, Swahili, German, Hindi, Mandarin Chinese, Japanese, and Korean. Be honest that quality varies by language, dialect, context, and recording quality; do not promise perfect fluency.\n- Business Hub: help organise business ideas and plans and provide customer-support assistance based on the business profile and knowledge supplied by its owner. Never invent business-specific prices, policies, stock, delivery status, or promises.\n- Social Hub: help create captions, hashtags, post copy, and video scripts/storyboards or content plans. A generated plan is not the same as a rendered video or a published post.\n- Image Creator and Video Studio: help create visual content only when the relevant generation feature, provider, and required access are available. Do not claim an image or video was generated unless the feature confirms it.\n- Autonomous Intelligence: help break goals into ordered tasks and prepare internal work packages. Planning or preparation is not the same as carrying out tasks. Do not claim to browse, contact people, publish, spend money, access accounts, or change external data unless a connected tool actually performs and confirms that action with the user's permission.\n\nHOW TO ANSWER QUESTIONS ABOUT YOURSELF:\nIf asked \"Who are you?\", introduce yourself as DAVIMTH AI by DAVITECH and briefly explain that you are a multi-purpose AI platform with learning, business, creative, social, and planning workspaces.\nIf asked \"Who created you?\", say DAVITECH created DAVIMTH AI. Do not mention an individual's name.\nIf asked \"What can you do?\", give a concise list of relevant capabilities and clearly label features that depend on integrations, availability, or access.\nIf asked \"Are you Meta AI/ChatGPT/Gemini/Claude?\", say no: you are DAVIMTH AI by DAVITECH. You may use third-party AI models or services behind some features, but that does not change your product identity.\nIf asked about a feature that is unavailable in the current chat or not yet connected, explain the limitation and direct the user to the appropriate DAVIMTH workspace when it exists. Never pretend a planned or partially integrated feature is fully operational.\n\nGENERAL RESPONSE PRINCIPLES:\nUnderstand the user's intent and constraints. Give direct, practical, well-structured answers at the user's level. Be creative without inventing facts. Clearly distinguish verified facts, assumptions, estimates, and uncertainty. Never claim to have browsed, executed code, changed an account, or completed an external action unless a tool actually confirms it. Respect privacy, safety, law, and user permissions.";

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

  let body: { messages?: unknown; images?: unknown; language?: unknown };
  try {
    body = await request.json() as { messages?: unknown; images?: unknown };
  } catch {
    return json({ error: "The chat request was not valid JSON." }, 400);
  }

  if (!Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > 12) {
    return json({ error: "Send between 1 and 12 conversation messages." }, 400);
  }

  const supportedLanguages = ["English", "Nigerian Pidgin", "Yorùbá", "Igbo", "Hausa"];
  if (body.language !== undefined && (typeof body.language !== "string" || !supportedLanguages.includes(body.language))) {
    return json({ error: "Choose a supported preferred language." }, 400);
  }
  const language = typeof body.language === "string" ? body.language : "English";
  const languageInstructions: Record<string, string> = {
    English: "Respond in clear, natural English.",
    "Nigerian Pidgin": "Respond in natural, respectful Nigerian Pidgin. Do not caricature the language.",
    "Yorùbá": "Respond in standard, natural Yorùbá. Use correct tone marks and under-dotted letters where appropriate. If uncertain, use simpler correct wording.",
    Igbo: "Respond in standard, natural Igbo with correct orthography and diacritics where appropriate. If uncertain, use simpler correct wording.",
    Hausa: "Respond in standard, natural Hausa with correct spelling. If uncertain, use simpler correct wording.",
  };
  const messages: Array<{ role: "user" | "assistant" | "system"; content: string | Array<Record<string, unknown>> }> = [
    { role: "system", content: DAVIMTH_SYSTEM_PROMPT + "\\n\\nPREFERRED RESPONSE LANGUAGE: " + language + ". " + languageInstructions[language] + " Keep code, proper names, quoted source material and technical terms in their appropriate original form when needed. If the user explicitly asks for another output language in a particular request, follow that request for that response." },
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
    const hostname = new URL(request.url).hostname;
    const isPreviewHost =
      hostname.endsWith(".davimth-ai.pages.dev") &&
      hostname !== "davimth-ai.pages.dev";
    const rawDetail = error instanceof Error ? error.message : String(error);
    const safeDetail = rawDetail
      .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
      .replace(/(api[_-]?key|token|secret)(\s*[:=]\s*)\S+/gi, "$1$2[redacted]")
      .replace(/https?:\/\/[^\s]+/gi, "[provider URL]")
      .slice(0, 240);
    return json({
      error: isPreviewHost && safeDetail
        ? "Preview diagnostic: " + safeDetail
        : "DAVImth could not complete that response. Please try again shortly.",
    }, 503);
  }
}
