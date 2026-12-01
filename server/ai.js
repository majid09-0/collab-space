function localSummary(text) {
  const sentences = String(text).replace(/\s+/g, ' ').split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
  return sentences.length
    ? '- ' + sentences.slice(0, 5).join('\n- ')
    : 'No meaningful notes are available to summarize.';
}

function localAnswer({ notes, prompt }) {
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) return 'Please add a question or task for me.';
  if (/summary|summar|not|saaransh|सारांश/i.test(cleanPrompt))
    return localSummary(notes);
  if (/next|todo|task|plan|kaam|kya/i.test(cleanPrompt))
    return 'Next steps:\n- Review the shared notes\n- Divide tasks among team members\n- Set a deadline for each task';
  return 'I am currently using the built-in fallback. Review the key points in the shared notes and turn them into specific tasks.';
}

async function ask(system, content, max = 500) {
  const anthropicKey = String(process.env.ANTHROPIC_API_KEY || '').trim();
  const geminiKey = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  const openAiKey = String(process.env.OPENAI_API_KEY || '').trim();

  try {
    if (anthropicKey) {
      const models = [...new Set([
        String(process.env.AI_MODEL || '').trim(),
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
            'x-api-key': anthropicKey,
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
        if (resp.ok) return data.content?.find((part) => part.type === 'text')?.text || null;
        if (!/model.*not.*(found|supported)|not.*supported.*model/i.test(data.error?.message || '')) {
          return `AI error: ${data.error?.message || `Anthropic request failed (${resp.status})`}`;
        }
      }
    }

    if (geminiKey) {
      const model = process.env.AI_MODEL || 'gemini-2.5-flash';
      const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: content }] }],
          generationConfig: { maxOutputTokens: max },
        }),
        signal: AbortSignal.timeout(30_000),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok) return data.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('') || null;
      return `AI error: ${data.error?.message || `Gemini request failed (${resp.status})`}`;
    }

    if (openAiKey) {
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${openAiKey}`,
        },
        body: JSON.stringify({
          model: process.env.AI_MODEL || 'gpt-4o-mini',
          max_tokens: max,
          messages: [{ role: 'system', content: system }, { role: 'user', content }],
        }),
        signal: AbortSignal.timeout(30_000),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok) return data.choices?.[0]?.message?.content || null;
      return `AI error: ${data.error?.message || `OpenAI request failed (${resp.status})`}`;
    }

    return null;
  } catch (error) {
    if (error?.name === 'TimeoutError') return 'AI error: The AI provider did not respond in 30 seconds.';
    return 'AI error: Could not reach the AI provider. Check server internet access.';
  }
}

export async function summarize(text) {
  const out = await ask(
    'You summarise team notes for a student study group.',
    `Summarize these notes as short bullet points, then list action items:\n\n${text}`
  );
  return out ?? localSummary(text);
}

export async function teammate({ notes, history, prompt }) {
  const out = await ask(
    'You are "AI teammate" inside a study group workspace for placement preparation. Answer briefly and practically, in the same language the person writes in. Use the shared notes and recent chat as context.',
    `Shared notes:\n${notes.slice(0, 4000) || '(empty)'}\n\nRecent chat:\n${history}\n\nRequest: ${prompt}`
  );
  return out ?? localAnswer({ notes, prompt });
}
