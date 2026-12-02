// Provider-agnostic LLM interface: { complete({ system, messages }) -> string }
// Add providers here; the rest of the code never imports a vendor SDK.

export function createLLM(env = process.env) {
  if (env.ANTHROPIC_API_KEY) {
    return anthropicProvider(env.ANTHROPIC_API_KEY, env.LLM_MODEL || 'claude-sonnet-5-5');
  }
  return null; // FAQ-only mode
}

function anthropicProvider(apiKey, model) {
  return {
    async complete({ system, messages }) {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({ model, max_tokens: 400, system, messages }),
      });
      if (!res.ok) throw new Error(`LLM error ${res.status}`);
      const data = await res.json();
      return data.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
    },
  };
}
