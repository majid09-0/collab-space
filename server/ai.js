// All AI calls go through ask(). Without ANTHROPIC_API_KEY it returns null and callers show a fallback.
async function ask(system, content, max = 500) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const resp = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: process.env.AI_MODEL || 'claude-sonnet-5-5',
      max_tokens: max,
      system,
      messages: [{ role: 'user', content }],
    }),
  });
  const data = await resp.json();
  return data.content?.[0]?.text || 'AI error: ' + (data.error?.message || 'unknown');
}

export async function summarize(text) {
  const out = await ask(
    'You summarise team notes for a student study group.',
    `Summarize these notes as short bullet points, then list action items:\n\n${text}`
  );
  return out ?? 'AI key not set on the server. Preview of the notes:\n' + text.slice(0, 300) + (text.length > 300 ? '...' : '');
}

// The "@ai" teammate in chat: sees the shared notes and the recent chat
export async function teammate({ notes, history, prompt }) {
  const out = await ask(
    'You are "AI teammate" inside a study group workspace for placement preparation. Answer briefly and practically, in the same language the person writes in. Use the shared notes and recent chat as context.',
    `Shared notes:\n${notes.slice(0, 4000) || '(empty)'}\n\nRecent chat:\n${history}\n\nRequest: ${prompt}`
  );
  return out ?? 'The AI key is not set on the server yet. Add ANTHROPIC_API_KEY in server/.env and restart.';
}
