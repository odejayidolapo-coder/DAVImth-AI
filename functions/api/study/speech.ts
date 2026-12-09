type Env = { ELEVENLABS_API_KEY?: string };

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

const DEFAULT_VOICE = "QZLbid8N3SmCTwflu4O4"; // Mama Adunni — Nigerian storyteller voice

export async function onRequestPost({ request, env }: { request: Request; env: Env }) {
  if (!env.ELEVENLABS_API_KEY) return json({ error: "ElevenLabs is not configured for this preview yet." }, 503);
  let body: { text?: unknown; language?: unknown; dialect?: unknown };
  try { body = await request.json() as typeof body; }
  catch { return json({ error: "Invalid speech request." }, 400); }

  if (typeof body.text !== "string" || !body.text.trim() || body.text.length > 5000) {
    return json({ error: "Speech text must contain 1–5000 characters." }, 400);
  }
  const language = typeof body.language === "string" ? body.language.slice(0, 24) : "en-NG";
  // The voice has a Nigerian Yoruba-English character. Multilingual v2 is
  // attempted for supported languages; the client falls back to device TTS
  // if the provider cannot render the requested language.
  const prefix = language.startsWith("yo-") ? "Yoruba" : language;
  const textForVoice = body.dialect === "ijebu"
    ? "Speak the following in a natural Nigerian Yoruba style. The requested variety is Ijebu Yoruba; do not imitate another dialect. Text: " + body.text
    : body.text;
  const response = await fetch("https://api.elevenlabs.io/v1/text-to-speech/" + DEFAULT_VOICE + "?output_format=mp3_44100_128", {
    method: "POST",
    headers: { "xi-api-key": env.ELEVENLABS_API_KEY, "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify({ text: textForVoice, model_id: "eleven_multilingual_v2", language_code: prefix === "Yoruba" ? "yo" : undefined, voice_settings: { stability: 0.48, similarity_boost: 0.78, style: 0.22, use_speaker_boost: true } }),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 500);
    return json({ error: "ElevenLabs could not generate speech for this language. " + detail }, response.status === 429 ? 429 : 502);
  }
  return new Response(response.body, {
    status: 200,
    headers: { "content-type": "audio/mpeg", "cache-control": "no-store", "x-davimth-voice": "elevenlabs" },
  });
}
