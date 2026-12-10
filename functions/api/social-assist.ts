type WorkersAI = {
  run: (model: string, input: Record<string, unknown>) => Promise<{ response?: string; result?: string }>;
};
type Env = { AI?: WorkersAI };

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

const platforms = ["Facebook", "Instagram", "TikTok", "WhatsApp Business", "YouTube", "LinkedIn", "X", "Pinterest"];
const actions = ["caption", "hashtags", "format", "video-plan", "image-concept", "improve", "chat"] as const;
type Action = typeof actions[number];

const platformGuidance: Record<string, string> = {
  Facebook: "Use a clear conversational opening, useful context, readable short paragraphs and a direct action. Avoid excessive hashtags.",
  Instagram: "Lead with a strong visual hook, keep the caption scannable, and use a small relevant hashtag set. Do not rely on a link in the caption.",
  TikTok: "Use an immediate spoken-style hook, concise energetic wording and a clear reason to watch or act. Keep hashtags focused.",
  "WhatsApp Business": "Write naturally and personally, keep it concise, make the offer and next step unmistakable, and avoid hashtag clutter.",
  YouTube: "Use a compelling video-oriented hook, searchable natural keywords and a clear viewer action. Do not write a fake title or claim a video exists.",
  LinkedIn: "Use a professional, credible tone, explain business value and avoid exaggerated hype. Keep the call to action relevant.",
  X: "Make the message concise, clear and conversation-friendly. Prioritise one main idea and avoid stuffing hashtags.",
  Pinterest: "Use descriptive, search-friendly wording focused on the idea, product benefit and intended inspiration. Keep the call to action practical.",
};

const instructions: Record<Action, string> = {
  caption: [
    "Create the complete, publish-ready marketing caption. Do not paraphrase, summarize or repeat the brief.",
    "Identify the strongest truthful customer benefit, then write a distinct hook, clear offer/value, useful detail and specific call to action.",
    "Make the copy sound human and native to the selected platform, not like generic AI advertising.",
    "Use only facts supplied by the user. Never invent price, discount, stock, testimonials, guarantees, delivery, location, contact details or business claims.",
    "If a key fact is missing, omit it or use a neutral phrase; do not ask a question unless the task cannot be completed safely.",
    "Return only the finished caption.",
  ].join(" "),
  hashtags: "Return 8–12 relevant hashtags only, each beginning with #. Mix specific topic, product/category and audience/discovery tags where appropriate. Avoid irrelevant, repetitive or misleading tags. Do not add an introduction.",
  format: [
    "Produce the finished platform-adapted version of the CURRENT CAPTION, not instructions about formatting.",
    "Preserve every factual detail, price, offer, promise and intended meaning. Do not invent or silently change facts.",
    "Apply the selected platform's natural style and length. If the current caption is missing, return a clear error rather than inventing a replacement.",
    "Return only the final post.",
  ].join(" "),
  "image-concept": [
    "Prepare an image-generation concept and prompt. DO NOT generate an image in this step.",
    "Explain exactly what the image should show before any image is created: main subject, setting, composition, visual style, lighting, colour direction and intended marketing message.",
    "Use a realistic, achievable visual. Do not invent product models, prices, discounts, testimonials, customer endorsements, physical stores, logos, offers or claims. Do not introduce a physical retail setting unless the brief explicitly requests one and confirms it exists.",
    "Do not put words, logos, fake interface text, prices or contact details inside the image. Leave clean space for the user to add correct text later.",
    "Finish with a clearly labelled IMAGE PROMPT that can be used to create the proposed visual. Keep it specific and faithful to the campaign brief.",
    "Return a concise concept preview followed by the image prompt. The user must approve or edit it before image generation.",
  ].join(" "),
  "video-plan": [
    "Create a practical short advert production script and storyboard, not a summary or a video file.",
    "Default to a 20–30 second vertical social video unless the brief specifies otherwise.",
    "Include: objective and audience; duration and format; opening hook; a scene-by-scene table with timestamps, visuals, voiceover/dialogue, on-screen text and transitions; music/sound direction; final call to action; and a simple filming/editing checklist.",
    "Make every scene achievable with a phone and ordinary small-business resources. Use supplied facts only and mark any missing product footage as a suggestion, not as existing footage.",
    "Never invent social proof, customer testimonials, reviews, popularity, best/biggest/cheapest claims, discounts, exclusive offers, stock, delivery promises, physical premises or availability. Never use vague claims such as 'our customers love us' unless the brief provides verified evidence.",
    "If the brief is short, create a modest brand-awareness advert using only what is known. Use a neutral CTA such as 'Explore [brand]' rather than inventing a promotion or urgency.",
    "Return a complete structured plan.",
  ].join(" "),
  chat: [
    "You are having a natural, helpful conversation with the user as their advertising creative partner. Respond to the latest message in context; do not behave like a rigid form or just repeat the user's words.",
    "ONE ITEM PER ADVERT: For One product, create an advert for exactly one product. For One service, exactly one service. For One property, exactly one property. Never combine multiple products, services or properties in one advert. Brand awareness is the only option that may describe the broader marketplace or business.",
    "Ask only one short, necessary follow-up question at a time when important information is missing. Do not interrogate the user. If there is enough information, produce a finished, platform-appropriate advert caption and a concise visual direction. Clearly label the caption so the user can copy it.",
    "Accept natural revision requests such as make it shorter, change the tone, use Nigerian Pidgin, strengthen the hook, or keep the price unchanged. Revise the actual advert, not just explain how.",
    "Use only facts supplied in the conversation and campaign details. Never invent price, discount, stock, specifications, reviews, guarantees, location, delivery, contact details or availability. If a detail is missing, omit it or ask one useful question.",
    "Be conversational, concise, warm and practical. Do not force the user to use special commands."
  ].join(" "),
  improve: [
    "Edit the CURRENT CAPTION by applying the user's correction precisely.",
    "Make the requested change in the actual caption. Do not merely describe the change, repeat the feedback, argue, or explain.",
    "Preserve all facts, prices, offers, names and claims unless the user explicitly asks to change them. Never introduce unsupported claims.",
    "Return only the complete corrected caption.",
  ].join(" "),
};

export async function onRequestPost(context: { request: Request; env: Env }) {
  const { request, env } = context;
  if (!env.AI || typeof env.AI.run !== "function") {
    return json({ error: "The DAVImth AI writing service is not enabled in this deployment." }, 503);
  }

  let body: { action?: unknown; platform?: unknown; brief?: unknown; caption?: unknown; feedback?: unknown; language?: unknown; conversation?: unknown };
  try { body = await request.json() as typeof body; }
  catch { return json({ error: "The content request was not valid JSON." }, 400); }

  if (typeof body.action !== "string" || !actions.includes(body.action as Action)) {
    return json({ error: "Choose a valid content action." }, 400);
  }
  if (typeof body.platform !== "string" || !platforms.includes(body.platform)) {
    return json({ error: "Choose a supported social platform." }, 400);
  }
  if (typeof body.brief !== "string" || !body.brief.trim() || body.brief.length > 4000) {
    return json({ error: "Describe what you are promoting in 1–4,000 characters." }, 400);
  }

  if (body.language !== undefined && (typeof body.language !== 'string' || body.language.length > 80)) return json({ error: 'Choose a valid output language.' }, 400);

  if (body.action === "chat") {
    if (!Array.isArray(body.conversation) || body.conversation.length < 1 || body.conversation.length > 12) return json({ error: "Send a conversation with 1–12 messages." }, 400);
    for (const item of body.conversation) {
      if (!item || typeof item !== "object") return json({ error: "A conversation message is invalid." }, 400);
      const message = item as { role?: unknown; content?: unknown };
      if ((message.role !== "user" && message.role !== "assistant") || typeof message.content !== "string" || !message.content.trim() || message.content.length > 2500) return json({ error: "A conversation message has invalid content." }, 400);
    }
    if ((body.conversation[body.conversation.length - 1] as { role?: unknown }).role !== "user") return json({ error: "The latest conversation message must be from you." }, 400);
  }

  const action = body.action as Action;
  const caption = typeof body.caption === "string" ? body.caption.trim().slice(0, 5000) : "";
  const feedback = typeof body.feedback === "string" ? body.feedback.trim().slice(0, 1500) : "";
  if ((action === "improve" || action === "format") && !caption) {
    return json({ error: action === "improve" ? "Write or generate a caption before requesting improvements." : "Create or enter a caption before formatting it for a platform." }, 400);
  }
  if (action === "improve" && !feedback) {
    return json({ error: "Tell DAVImth what to correct or improve." }, 400);
  }

  const prompt = [
    "ROLE: You are DAVImth Advert Studio, a senior, practical marketing strategist and creative producer.",
    "PRIMARY RULE: Complete the exact requested task. The brief is source information, not text to rephrase. Never echo the user's instruction as the answer.",
    "QUALITY STANDARD: Be specific, persuasive, clear, culturally natural and useful to a real small business. Avoid clichés, filler, robotic openings and unsupported superlatives.",
    "FACT SAFETY: Treat the campaign brief as the only source of business facts. Never invent prices, discounts, stock, reviews, guarantees, locations, contact details, delivery terms or product specifications.",
    `SELECTED PLATFORM: ${body.platform}`,
    `OUTPUT LANGUAGE: ${typeof body.language === 'string' && body.language.trim() ? body.language.trim() : 'Auto-detect from the user brief and preserve its language.'}`,
    'SPELLING AND LANGUAGE QUALITY: Use fluent, natural, idiomatic language with correct spelling, grammar, punctuation and word choice. Follow the explicitly selected language; if Auto-detect is selected, follow the language requested in the brief. Preserve writing systems, accents, diacritics and language-specific characters. Use standard Yoruba, Igbo and Hausa orthography; preserve Yoruba tone marks and under-dotted letters when required by the requested style; preserve Igbo diacritics; use correct Arabic script and shaping; preserve French, Spanish and Portuguese accents. Never mix languages unnecessarily. Never invent a translation or spelling when uncertain; use a simpler correct expression or flag uncertainty.',
    `PLATFORM CREATIVE GUIDANCE: ${platformGuidance[body.platform]}`,
    `CAMPAIGN BRIEF (source facts):\n${body.brief.trim()}`,
    ...( /\bdavimart\b/i.test(body.brief) ? [
      "VERIFIED DAVIMART BRAND CONTEXT: DAVIMART is a Nigerian online marketplace for products, services and properties. It is being piloted with an Ikorodu/Lagos-first focus. It is an online marketplace, not a physical retail shop. Do not claim that any specific product, seller, property, service, discount, customer review, delivery option or stock is currently available unless the campaign brief explicitly supplies that fact. Do not claim the marketplace is fully launched nationwide.",
      "DAVIMART IMAGE RULE: Never depict a physical DAVIMART shop, retail store, checkout counter, store shelves, shopping bags, or a shopper inside a store. DAVIMART is an ONLINE marketplace. For a DAVIMART brand-awareness image, show a person using a smartphone or laptop with an abstract, clean online marketplace interface. Visually suggest three distinct categories: products, services and properties (for example, a product photo tile, a service professional icon/photo tile, and a house/property tile). The screen must contain no readable generated text, fake logos, prices or invented listings. Use a polished navy-and-gold visual direction if appropriate, but do not invent or distort the official logo. The image must communicate online discovery, not an in-person shopping trip. Safe message: discover products, services and properties in one online marketplace; invite viewers to explore DAVIMART. Do not add unsupported claims."
    ] : []),
    ...(action === "chat" && Array.isArray(body.conversation) ? [
      "CONVERSATION HISTORY (oldest to newest):",
      ...body.conversation.map((item) => {
        const message = item as { role: "user" | "assistant"; content: string };
        return `${message.role === "user" ? "USER" : "DAVIMTH"}: ${message.content.trim()}`;
      }),
      `ADVERT TYPE AND EXTRA DETAILS: ${body.brief.trim()}`,
      "Respond to the latest user message as a natural chat assistant. The user may be asking a question, supplying details, or requesting a revision."
    ] : []),
    caption ? `CURRENT CAPTION TO WORK ON:\n${caption}` : "",
    feedback ? `USER'S REQUIRED CORRECTION:\n${feedback}` : "",
    `TASK: ${action}`,
    `TASK REQUIREMENTS: ${instructions[action]}`,
    "OUTPUT RULE: Return the requested finished deliverable only. Do not begin with 'Here is', do not explain your process, and do not repeat the brief.",
  ].filter(Boolean).join("\n\n");

  try {
    const result = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
      messages: [
        { role: "system", content: "Follow the user's selected marketing task exactly. Deliver usable work, not a paraphrase of the request. Preserve factual accuracy. If asked to revise, revise the content itself." },
        { role: "user", content: prompt },
      ],
      max_tokens: action === "video-plan" ? 2200 : action === "image-concept" ? 900 : action === "chat" ? 1400 : action === "caption" || action === "improve" ? 1200 : 700,
      temperature: action === "hashtags" || action === "image-concept" ? 0.3 : action === "improve" || action === "format" || action === "chat" ? 0.4 : action === "video-plan" ? 0.35 : 0.55,
    });
    const output = result.response || result.result;
    if (typeof output !== "string" || !output.trim()) {
      return json({ error: "The AI writer returned an empty result. Please try again." }, 502);
    }
    const firstDraft = output.trim();
    let cleaned = firstDraft;
    try {
      const proofread = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
        messages: [
          { role: "system", content: "You are a meticulous multilingual copy editor. Proofread this draft for spelling, grammar, punctuation, diacritics, accents and natural native phrasing. Preserve the language, meaning, structure, formatting, factual claims, names and numbers. Do not translate or add facts. Do not rewrite correct wording unnecessarily. Return only the complete corrected draft. If already correct, return it unchanged." },
          { role: "user", content: "Output language: " + (typeof body.language === "string" && body.language.trim() ? body.language.trim() : "Detect and preserve the language already used.") + "\n\nDraft to proofread:\n" + firstDraft },
        ],
        max_tokens: action === "video-plan" ? 2400 : action === "image-concept" ? 1000 : action === "chat" ? 1600 : 1400,
        temperature: 0.1,
      });
      const corrected = proofread.response || proofread.result;
      if (typeof corrected === "string" && corrected.trim()) cleaned = corrected.trim();
    } catch (proofreadError) {
      console.error("DAVImth proofreading pass failed; keeping original draft", proofreadError);
    }
    const normalized = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (normalized(cleaned) === normalized(body.brief.trim()) || (feedback && normalized(cleaned) === normalized(feedback))) {
      return json({ error: "The AI did not complete the requested task. Please try again or make your brief more specific." }, 502);
    }
    return json({ text: cleaned });
  } catch (error) {
    console.error("DAVImth social content generation failed", error);
    return json({ error: "The AI writer could not complete this request. Please try again shortly." }, 503);
  }
}
