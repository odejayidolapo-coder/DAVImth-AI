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
const actions = ["caption", "hashtags", "format", "video-plan", "improve"] as const;
type Action = typeof actions[number];

export async function onRequestPost(context: { request: Request; env: Env }) {
  const { request, env } = context;
  if (!env.AI || typeof env.AI.run !== "function") {
    return json({ error: "The DAVImth AI writing service is not enabled in this preview." }, 503);
  }

  let body: { action?: unknown; platform?: unknown; brief?: unknown; caption?: unknown; feedback?: unknown };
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
  const caption = typeof body.caption === "string" ? body.caption.slice(0, 5000) : "";
  const feedback = typeof body.feedback === "string" ? body.feedback.trim().slice(0, 1500) : "";
  const action = body.action as Action;
  if (action === "improve" && !feedback) {
    return json({ error: "Tell DAVImth what to correct or improve." }, 400);
  }

  const instructions: Record<Action, string> = {
    caption: "Write the actual finished marketing caption. Do not restate, summarize, or paraphrase the brief. Start with an attention-grabbing hook, explain the offer clearly, include a persuasive but truthful call to action, and use a natural tone. Do not invent prices, discounts, guarantees, stock, locations, contact details, or claims.",
    hashtags: "Return only 8–15 relevant hashtags, each beginning with #. Do not write an introduction or repeat the brief.",
    format: "Rewrite the supplied existing caption specifically for the selected platform. Preserve its meaning, facts, offer, tone, and call to action. Improve readability and fit the platform; do not merely describe how it could be formatted. Return only the finished post.",
    "video-plan": "Create a usable short-form advert video script and storyboard, not a summary of the brief. Include duration, hook, scene-by-scene visuals, spoken/onscreen words, transitions, and final call to action. Keep claims truthful and production practical. Return a clear structured plan.",
    improve: "Revise the existing caption by following the user's feedback exactly. Make the requested changes in the content itself. Preserve all facts not asked to change. Do not explain what you would change, do not defend the previous answer, and do not simply rephrase the feedback. Return only the corrected finished caption.",
  };

  const prompt = [
    "You are DAVImth Advert Studio, a practical marketing creator.",
    "Your job is to COMPLETE the requested content task, not to echo or reword the user's instruction.",
    "Use the exact business/product details supplied. Never invent missing facts. If an essential fact is missing, use neutral wording rather than making it up.",
    `Selected platform: ${body.platform}`,
    `Campaign brief: ${body.brief.trim()}`,
    caption ? `Current caption/content: ${caption}` : "",
    feedback ? `User correction/feedback: ${feedback}` : "",
    `Requested action: ${action}`,
    instructions[action],
    "Return finished content only, with no preamble such as 'Here is a rephrased version'.",
  ].filter(Boolean).join("\n\n");

  try {
    const result = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
      messages: [
        { role: "system", content: "You are an accurate, creative social media marketing specialist. Follow the requested action precisely. Never invent factual claims." },
        { role: "user", content: prompt },
      ],
      max_tokens: action === "video-plan" ? 1400 : 900,
      temperature: action === "hashtags" ? 0.35 : 0.65,
    });
    const text = result.response || result.result;
    if (typeof text !== "string" || !text.trim()) return json({ error: "The AI writer returned an empty result. Please try again." }, 502);
    return json({ text: text.trim() });
  } catch (error) {
    console.error("DAVImth social content generation failed", error);
    return json({ error: "The AI writer could not complete this request. Please try again shortly." }, 503);
  }
}
