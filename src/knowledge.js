// Minimal keyword retrieval over the tenant FAQ.
// Replace with embeddings + Postgres/pgvector once a client's content outgrows the FAQ.

const STOP = new Set(['the','a','an','is','are','do','you','your','i','to','of','for','and','or','what','how','can','me','my','we','it','in','on','at','please','tell','about','have','does','with']);

function tokens(s) {
  return (s.toLowerCase().match(/[a-z0-9]+/g) || [])
    .filter((t) => !STOP.has(t))
    .map((t) => (t.length > 3 && t.endsWith('s') ? t.slice(0, -1) : t));
}

export function retrieve(tenant, text, limit = 2) {
  const q = new Set(tokens(text));
  return (tenant.faq || [])
    .map((entry) => {
      const bag = new Set(tokens(`${entry.question} ${(entry.keywords || []).join(' ')}`));
      let score = 0;
      for (const t of q) if (bag.has(t)) score += 1;
      return { ...entry, score };
    })
    .filter((e) => e.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
