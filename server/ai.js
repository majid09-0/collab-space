// All AI calls go through ask(). API errors are returned without exposing the key.
async function ask(system, content, max = 500) {
  const key = String(process.env.ANTHROPIC_API_KEY || '').trim();
  if (!key) return null;

  try {
    const configuredModel = String(process.env.AI_MODEL || '').trim();
    const models = [...new Set([
      configuredModel,
      'claude-sonnet-4-5',
      'claude-sonnet-4-5-20250929',
      'claude-sonnet-4-20250514',
      'claude-3-7-sonnet-20250219',
      'claude-3-5-haiku-20241022',
    ].filter(Boolean))];

    for (const model of models) {
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: max,
          system,
          messages: [{ role: 'user', content }],
        }),
        signal: AbortSignal.timeout(30_000),
      });

      const data = await resp.json().catch(() => ({}));
      if (resp.ok) {
        return data.content?.find((part) => part.type === 'text')?.text
          || 'AI error: The model returned an empty response.';
      }

      const message = data.error?.message || `Anthropic request failed (${resp.status})`;
      const unsupportedModel = /model.*not.*(found|supported)|not.*supported.*model/i.test(message);
      if (unsupportedModel) continue;
      return `AI error: ${message}`;
    }
    return 'AI error: The API key cannot access a supported Claude model.';
  } catch (error) {
    if (error?.name === 'TimeoutError') return 'AI error: Anthropic did not respond in 30 seconds.';
    return 'AI error: Could not reach Anthropic. Check the server internet connection.';
  }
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
