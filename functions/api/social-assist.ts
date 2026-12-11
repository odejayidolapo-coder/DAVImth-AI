type WorkersAI = {
  run: (model: string, input: Record<string, unknown>) => Promise<{ response?: string; result?: string }>;
};
type Env = { AI?: WorkersAI; GEMINI_API_KEY?: string; OPENAI_API_KEY?: string };

type GenerationResult = { text: string; provider: "cloudflare" | "gemini" | "openai" };

async function generateWithFallback(
  env: Env,
  prompt: string,
  maxTokens: number,
  temperature: number,
): Promise<GenerationResult> {
  const failures: string[] = [];

  if (env.AI && typeof env.AI.run === "function") {
    try {
      const result = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
        messages: [
          { role: "system", content: "Follow the requested marketing task exactly. Deliver usable work, preserve factual accuracy, and do not invent facts." },
          { role: "user", content: prompt },
        ],
        max_tokens: maxTokens,
        temperature,
      });
      const text = result.response || result.result;
      if (typeof text === "string" && text.trim()) return { text: text.trim(), provider: "cloudflare" };
      throw new Error("Cloudflare Workers AI returned an empty response.");
    } catch (error) {
      failures.push("Cloudflare: " + safeProviderError(error));
    }
  }

  if (env.GEMINI_API_KEY) {
    try {
      const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent", {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: "You are DAVImth Advert Studio, a careful senior marketing creative. Follow the user's task exactly. Preserve facts and never invent business claims." }] },
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: maxTokens, temperature },
        }),
      });
      const data = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>; error?: { message?: string } };
      const text = data.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("").trim();
      if (!response.ok) throw new Error(data.error?.message || `Gemini request failed (HTTP ${response.status}).`);
      if (!text) throw new Error("Gemini returned an empty response.");
      return { text, provider: "gemini" };
    } catch (error) {
      failures.push("Gemini: " + safeProviderError(error));
    }
  }

  if (env.OPENAI_API_KEY) {
    try {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${env.OPENAI_API_KEY}` },
        body: JSON.stringify({
          model: "gpt-4.1-mini",
          messages: [
            { role: "system", content: "You are DAVImth Advert Studio, a careful senior marketing creative. Follow the user's task exactly. Preserve facts and never invent business claims." },
            { role: "user", content: prompt },
          ],
          max_tokens: maxTokens,
          temperature,
        }),
      });
      const data = await response.json() as { choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } };
      const text = data.choices?.[0]?.message?.content?.trim();
      if (!response.ok) throw new Error(data.error?.message || `OpenAI request failed (HTTP ${response.status}).`);
      if (!text) throw new Error("OpenAI returned an empty response.");
      return { text, provider: "openai" };
    } catch (error) {
      failures.push("OpenAI: " + safeProviderError(error));
    }
  }

  const detail = failures.length ? failures.join(" | ") : "No provider credentials are configured for this deployment.";
  throw new Error(detail.slice(0, 900));
}

function safeProviderError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/[\r\n]+/g, " ").replace(/(key|token|authorization)\s*[:=]\s*\S+/gi, "$1=[redacted]").slice(0, 240);
}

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
    "For ordinary product/service/property adverts, avoid generated words, logos, fake interface text, prices and contact details; leave clean space for a correct editable overlay. Exception: when the campaign is explicitly for a named brand and the user requests its name in the artwork, include that exact brand name prominently and spell it correctly; do not invent any other text or logo.",
    "Apply visual revision feedback literally to the composition. For requests such as 'make the computer fill the screen', specify an extreme close-up/full-bleed display occupying nearly the entire frame, not a laptop or monitor merely placed in a room. For requests such as 'write DAVIMTH AI boldly', specify the exact words DAVIMTH AI in large, bold, high-contrast typography as a dominant focal point. Do not ask the user to repeat clear visual feedback.",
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
    "You are DAVIMTH's senior advertising creative partner. Follow the latest user intent, not an outdated topic from earlier turns. When the user changes the campaign, switch cleanly and stop bringing the old product or topic back unless they ask for it.",
    "CAMPAIGN MODES: For One product, create an advert for exactly one product. For One service, exactly one service. For One property, exactly one property. For Brand / marketplace advert or a clear request to promote a brand, marketplace, multiple categories or different products together, create a brand-awareness campaign that may show multiple categories. A clear latest request for a marketplace/brand campaign overrides an earlier single-item discussion; do not keep asking about the old item.",
    "MASTER PROJECT PROMPTS: If the user pastes a long document headed MASTER PROJECT PROMPT, project brief, role instructions, numbered requirements, or similar, treat it as background reference and operating context. Extract only relevant brand facts, audience, visual identity, constraints and website details. Never copy the instruction document into a caption, image concept, script or other deliverable. Do not ask the user to repeat it. If the user later says 'don't talk about this again' or changes topic, respect that immediately.",
    "For a DAVIMART brand advert, promote DAVIMART as an online marketplace and show a curated mix of category cues such as electronics, fashion, home products, services, properties and vehicles only as general category illustrations. Do not imply that a particular item or seller is currently listed or available unless verified in the brief. Do not depict a physical DAVIMART shop.",
    "Ask only one short, necessary follow-up question at a time when important information is missing. Do not interrogate the user. If there is enough information, create a finished, platform-appropriate caption, focused visual concept and clear creative direction. Clearly separate the finished caption from explanations or questions.",
    "DESIGN QUALITY: Think like a senior art director and professional advertising designer. Specify one strong visual idea, clear hierarchy, deliberate composition, realistic lighting, premium materials/textures, balanced negative space, accurate brand colours, polished typography direction and a platform-appropriate crop. Avoid generic stock-photo concepts, clutter, random collages, distorted products, fake UI, gibberish text, watermarks and invented logos. Make the image concept specific enough for a production-quality image model.",
    "Accept natural revision requests such as make it shorter, change the tone, use Nigerian Pidgin, strengthen the hook, keep the price unchanged, change the colours or redesign the layout. Revise the actual deliverable, not just explain how.",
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
  if ((!env.AI || typeof env.AI.run !== "function") && !env.GEMINI_API_KEY && !env.OPENAI_API_KEY) {
    return json({ error: "No AI provider is configured. Add GEMINI_API_KEY and OPENAI_API_KEY as encrypted Cloudflare Pages environment secrets." }, 503);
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
    let conversationCharacters = 0;
    for (const item of body.conversation) {
      if (!item || typeof item !== "object") return json({ error: "A conversation message is invalid." }, 400);
      const message = item as { role?: unknown; content?: unknown };
      if ((message.role !== "user" && message.role !== "assistant") || typeof message.content !== "string" || !message.content.trim() || message.content.length > 10000) return json({ error: "Each message must contain between 1 and 10,000 characters." }, 400);
      conversationCharacters += message.content.length;
    }
    if (conversationCharacters > 18000) return json({ error: "This conversation is too long. Start a new advert or send a shorter background brief (maximum 18,000 characters across recent messages)." }, 400);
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

  // Deterministic completion path for DAVIMTH AI's own brand campaigns.
  // This prevents the model from repeatedly asking for facts already known by the app.
  if (body.action === "chat" && Array.isArray(body.conversation)) {
    const history = body.conversation.map((item) => {
      const entry = item as { role?: unknown; content?: unknown };
      return typeof entry.content === "string" ? entry.content : "";
    }).join("\n");
    const isDavimthBrand = /\bdavimth\s*ai\b/i.test(history + "\n" + body.brief);
    const isBrandCampaign = /brand\s*\/\s*marketplace advert|brand advert|brand campaign|marketplace advert/i.test(body.brief);
    const wantsCompletion = /do everything|everything you know|don't ask|do not ask|no more questions|just create|create the advert|make the advert|finali[sz]e|complete the campaign/i.test(history);
    if (isDavimthBrand && isBrandCampaign && wantsCompletion) {
      const asksGiftCard = /gift.?card/i.test(history);
      const asksLightBlue = /light blue|pale blue|sky blue/i.test(history);
      const asksGold = /gold/i.test(history);
      const palette = asksGiftCard
        ? `a premium gift-card-inspired composition using ${asksLightBlue ? "light blue" : "soft blue"} and ${asksGold ? "gold" : "warm metallic"} accents`
        : "a premium dark-navy and blue composition with restrained gold accents";
      const text = [
        "FACEBOOK CAPTION",
        "Meet DAVIMTH AI — one workspace bringing together AI tools for work, creativity and learning. Explore AI Chat, Autonomous Intelligence, Business Hub, AI Customer Support, Advert Studio, Image Creator, Video Studio and AI Study Buddy in one place. Create content, explore ideas and organise your work with a connected set of tools.",
        "",
        "Explore DAVIMTH AI: https://davimth-ai.pages.dev",
        "",
        "HASHTAGS",
        "#DAVIMTHAI #AIWorkspace #ArtificialIntelligence #Productivity #AITools #BusinessTools #CreativeTools",
        "",
        "IMAGE CONCEPT",
        `Create a polished, premium brand-awareness visual for DAVIMTH AI. Main subject: the DAVIMTH AI workspace represented as a clear, elegant digital product experience, with a small number of recognisable tool panels for AI Chat, Business Hub, Advert Studio and AI Study Buddy. Use ${palette}. Keep the layout uncluttered, readable and mobile-first, with DAVIMTH AI as the dominant brand name. Do not invent interface text, customer testimonials, statistics, prices, awards or feature claims. Leave generous spacing and strong contrast.`,
        "",
        "IMAGE PROMPT",
        `Design a high-quality social media brand advert for DAVIMTH AI, a multi-tool AI workspace. Show a refined digital workspace composition with a few clean, abstract interface panels representing chat, business organisation, advertising creativity and learning. Feature the exact brand name “DAVIMTH AI” prominently and spell it correctly. Use ${palette}. Sophisticated typography, excellent spacing, balanced composition, crisp details, professional art direction, square-safe layout for Facebook. No fake testimonials, numbers, prices, badges, unreadable interface copy, watermarks or invented logos.`
      ].join("\n");
      return json({ text, provider: "brand-context" });
    }
  }

  // Deterministic image-concept fallback for DAVIMTH AI's own advert.
  // This keeps the brand's known visual brief usable when provider quotas are exhausted.
  if (body.action === "image-concept" && /\\bdavimth\\s*ai\\b/i.test(body.brief)) {
    const brief = body.brief + " " + (typeof body.feedback === "string" ? body.feedback : "");
    const giftCard = /gift.?card/i.test(brief);
    const lightBlue = /light blue|pale blue|sky blue/i.test(brief);
    const gold = /gold/i.test(brief);
    const palette = giftCard
      ? `soft ${lightBlue ? "light-blue" : "blue"} gift-card surfaces with refined ${gold ? "gold" : "warm metallic"} foil accents`
      : "deep navy and blue surfaces with restrained gold accents";
    const concept = [
      "IMAGE CONCEPT",
      `Create a premium, gift-card-inspired brand visual for DAVIMTH AI. Use a clean, elegant horizontal or square digital gift-card composition with rounded corners, layered ${palette}, subtle embossed detailing and generous negative space. Make the exact words “DAVIMTH AI” the largest, clearest focal point. Add only a few restrained abstract interface motifs suggesting AI Chat, Business Hub, Advert Studio and AI Study Buddy; keep them secondary and do not invent readable interface labels. The overall impression should be modern, trustworthy, polished and technology-focused, with strong mobile-screen legibility.`,
      "",
      "IMAGE PROMPT",
      `Create a high-end social media advert artwork for DAVIMTH AI. Art direction: a premium digital gift card, not a photograph of a physical gift card. Use ${palette}; elegant rounded card geometry, soft dimensional layering, fine metallic foil details, subtle studio lighting and crisp edges. Place the exact brand name “DAVIMTH AI” prominently in bold, perfectly legible typography, centered as the hero. Include only a few small abstract visual cues for chat, business tools, advertising creativity and learning. Keep the composition uncluttered, balanced and square-safe for Facebook and Instagram. No people, fake testimonials, statistics, prices, discounts, badges, invented logos, watermarks or gibberish text.`
    ].join("\\n");
    return json({ text: concept, provider: "brand-context" });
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
    ...(/\bdavimth\s*ai\b/i.test([body.brief, ...(Array.isArray(body.conversation) ? body.conversation.map(item => typeof (item as { content?: unknown })?.content === "string" ? (item as { content: string }).content : "") : [])].join(" ")) ? [
      "VERIFIED DAVIMTH AI BRAND CONTEXT: DAVIMTH AI is the AI workspace shown in this application. Its visible workspace areas are AI Chat, Autonomous Intelligence, Business Hub, AI Customer Support, Advert Studio, Image Creator, Video Studio and AI Study Buddy. Describe it as one workspace bringing these AI and productivity tools together. Advert Studio can prepare campaign copy, hashtags, visual concepts and image-generation prompts, and can create images through its dedicated image workflow. Do not claim that social accounts are connected, posts publish automatically, video files are rendered, subscriptions are active, or any feature is unlimited; the app itself labels several integrations and capabilities as planned or not yet connected. Do not invent customers, reviews, prices, performance statistics or guarantees.",
      "DAVIMTH AI BRAND CREATIVE: Use the name exactly as 'DAVIMTH AI'. Use a premium dark-navy/blue visual direction with restrained gold accents. If the selected advert type is Brand / marketplace advert and the user mentions DAVIMTH AI, treat that alone as a complete brief: do not ask what product, focus areas, audience, website or features they mean. Choose a sensible brand-awareness objective and audience of individuals, creators and small businesses; create the complete campaign immediately using the verified workspace areas. Do not ask follow-up questions when reasonable defaults can safely complete the task. Return distinct sections: FACEBOOK CAPTION, HASHTAGS, IMAGE CONCEPT and IMAGE PROMPT. The caption must include a natural call to action and the official website https://davimth-ai.pages.dev. A neutral CTA is 'Explore DAVIMTH AI: https://davimth-ai.pages.dev'.",
      "DAVIMTH AI WEBSITE: The official website is https://davimth-ai.pages.dev. Use this exact URL in DAVIMTH AI brand campaigns unless the user explicitly supplies a replacement. Never invent a different domain or request the user to repeat the known website."
    ] : []),
    ...( /\bdavimart\b/i.test([body.brief, ...(Array.isArray(body.conversation) ? body.conversation.map(item => typeof (item as { content?: unknown })?.content === "string" ? (item as { content: string }).content : "") : [])].join(" ")) ? [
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
      "Respond to the latest user message as a natural chat assistant. The user may be asking a question, supplying details, or requesting a revision.",
      "MASTER-PROMPT HANDLING: If the user pastes a project/master prompt, treat it as background reference only. Never ask them to repeat or shorten it unless it exceeds the stated limit. Do not turn its instructions into advert copy. If it identifies DAVIMART, use the DAVIMART brand context. If the user asks to promote DAVIMART generally, create a marketplace/brand campaign featuring products, services and properties; do not ask them to name one product. If they have only pasted background instructions without asking for a specific advert, briefly confirm the context and ask what campaign they want to create.",
      "FINAL COMBINATION RULE: When the user says combine everything, finalize it, put it all together, or indicates the brief is complete, stop asking questions. Also treat a short reply such as 'yes', 'all', 'that's all', or 'everything' as confirmation when the immediately preceding DAVIMTH question asks whether to finalize or whether the user has more details; do not ask another confirmation question. Return exactly three clearly separated sections: FACEBOOK CAPTION (caption only, no visual description), HASHTAGS (relevant short set), and IMAGE CONCEPT (a concise visual direction only). Include a natural call to action and the verified DAVIMART website when relevant. Never put image prompts, production notes, or assistant questions inside the caption. Do not invent facts. The response must be ready for the user to transfer into the corresponding fields."
    ] : []),
    caption ? `CURRENT CAPTION TO WORK ON:\n${caption}` : "",
    feedback ? `USER'S REQUIRED CORRECTION:\n${feedback}` : "",
    `TASK: ${action}`,
    `TASK REQUIREMENTS: ${instructions[action]}`,
    "OUTPUT RULE: Return the requested finished deliverable only. Do not begin with 'Here is', do not explain your process, and do not repeat the brief.",
  ].filter(Boolean).join("\n\n");

  try {
    const maxTokens = action === "video-plan" ? 2200 : action === "image-concept" ? 900 : action === "chat" ? 1400 : action === "caption" || action === "improve" ? 1200 : 700;
    const temperature = action === "hashtags" || action === "image-concept" ? 0.3 : action === "improve" || action === "format" || action === "chat" ? 0.4 : action === "video-plan" ? 0.35 : 0.55;
    const generated = await generateWithFallback(env, prompt, maxTokens, temperature);
    const firstDraft = generated.text;
    let cleaned = firstDraft;
    let proofreadingProvider: GenerationResult["provider"] | undefined;
    try {
      const proofread = await generateWithFallback(env, "Proofread this draft for spelling, grammar, punctuation, diacritics, accents and natural native phrasing. Preserve the language, meaning, structure, formatting, factual claims, names and numbers. Do not translate or add facts. Return only the complete corrected draft.\n\nOutput language: " + (typeof body.language === "string" && body.language.trim() ? body.language.trim() : "Detect and preserve the language already used.") + "\n\nDraft:\n" + firstDraft, action === "video-plan" ? 2400 : action === "image-concept" ? 1000 : action === "chat" ? 1600 : 1400, 0.1);
      proofreadingProvider = proofread.provider;
      const corrected = proofread.text;
      if (typeof corrected === "string" && corrected.trim()) cleaned = corrected.trim();
    } catch (proofreadError) {
      console.error("DAVImth proofreading pass failed; keeping original draft", safeProviderError(proofreadError));
    }
    const normalized = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (normalized(cleaned) === normalized(body.brief.trim()) || (feedback && normalized(cleaned) === normalized(feedback))) {
      return json({ error: "The AI did not complete the requested task. Please try again or make your brief more specific." }, 502);
    }
    return json({ text: cleaned, provider: generated.provider, proofreadingProvider });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error("DAVImth social content generation failed", detail);
    const safeDetail = detail.replace(/[\\r\\n]+/g, " ").slice(0, 360);
    return json({ error: safeDetail ? `AI writing failed: ${safeDetail}` : "The AI writing service failed unexpectedly. Please try again." }, 503);
  }
}
