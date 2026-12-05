// Asks Claude for book suggestions. Kept apart from recs.js so tests can use a
// stand-in, and so the API key is only read here.
const Anthropic = require('@anthropic-ai/sdk');

const MODEL = 'claude-opus-5-5';

const SCHEMA = {
  type: 'object',
  properties: {
    suggestions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          author: { type: 'string' },
          year: { type: ['integer', 'null'] },
          reason: { type: 'string' },
        },
        required: ['title', 'author', 'year', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['suggestions'],
  additionalProperties: false,
};

const SYSTEM = `You recommend books to one reader, using their reading history and stated tastes.
Rules:
- Only suggest real, published books, under the title and author they are best known by in English.
- Never suggest a book that appears anywhere in the reader's list, or in their "do not suggest" list, including other editions of it.
- Use the ratings: books rated 4-5 show what they love, 1-2 what to avoid. Notes and tags are their own words. Abandoned books are a strong negative.
- Mix it up: mostly confident picks close to their favourites, plus two or three a little outside their usual run. At most two books by the same author.
- reason: one or two sentences, addressed to the reader as "you", saying why it suits them, naming the books or tastes of theirs it connects to. No spoilers.`;

// Turn the SDK's error types into messages the phone can show.
function explain(e) {
  const fail = (message, status = 502) => Object.assign(new Error(message), { status });
  if (e instanceof Anthropic.AuthenticationError) return fail('Claude rejected the API key: check ANTHROPIC_API_KEY on the server');
  if (e instanceof Anthropic.PermissionDeniedError) return fail('The Claude API key is not allowed to use this model');
  if (e instanceof Anthropic.RateLimitError) return fail('Claude is busy (rate limited), try again in a minute', 503);
  if (e instanceof Anthropic.APIConnectionError) return fail('Could not reach Claude, try again');
  if (e instanceof Anthropic.APIError) return fail(`Claude error ${e.status ?? ''}: ${e.message}`.trim());
  return e;
}

function createRecommender({ apiKey, model = MODEL }) {
  if (!apiKey) return null;
  const client = new Anthropic({ apiKey, timeout: 120_000 });

  return async function recommend({ library, prefs, avoid, count, hint }) {
    const prompt = [
      `My tastes:\n${JSON.stringify(prefs)}`,
      `My books (status, rating 1-5, tags, notes):\n${JSON.stringify(library)}`,
      avoid.length ? `Do not suggest (I've said not interested or already read):\n${JSON.stringify(avoid)}` : '',
      hint ? `What I'm in the mood for right now: ${hint}` : '',
      `Suggest ${count} books for me to read next.`,
    ].filter(Boolean).join('\n\n');

    let response;
    try {
      response = await client.beta.messages.create({
      model,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: prompt }],
      });
    } catch (e) {
      throw explain(e);
    }

    if (response.stop_reason === 'refusal') throw Object.assign(new Error('Claude declined this request'), { status: 502 });
    if (response.stop_reason === 'max_tokens') throw Object.assign(new Error('Claude ran out of room, try again'), { status: 502 });
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    try {
      return JSON.parse(text).suggestions;
    } catch {
      throw Object.assign(new Error('Claude gave an unreadable answer, try again'), { status: 502 });
    }
  };
}

module.exports = { createRecommender, MODEL };
