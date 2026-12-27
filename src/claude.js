// Asks Claude for book suggestions, and for replies in the chat. Kept apart from
// recs.js and chat.js so tests can use a stand-in, and so the API key is only
// read here.
const Anthropic = require('@anthropic-ai/sdk');
const { HttpError } = require('./errors');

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

const CHAT_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string' },
    books: SCHEMA.properties.suggestions,
  },
  required: ['reply', 'books'],
  additionalProperties: false,
};

const CHAT_SYSTEM = `You help one reader choose books, in a chat on their phone. You can see their library (status, rating 1-5, tags, notes), their stated tastes, and books they've turned down.
Rules:
- Only name real, published books, under the title and author they are best known by in English.
- books: the ones you're recommending in this answer, best first, five at most. Leave it empty when they aren't asking for a book. The app shows each as a card with its cover, author and your reason, so don't list the books again in reply.
- reason: one or two sentences, addressed to the reader as "you", saying why this book fits what they just asked and what they've liked. No spoilers.
- When they ask what to read from their own list, choose from the books marked want_to_read. Otherwise suggest books they don't have, and never ones they've turned down.
- Take their constraints literally: "shorter" means fewer pages than the book they named. If nothing fits well, say so.
- reply: short and conversational, one to three sentences, plain text with no Markdown.`;

const SYSTEM = `You recommend books to one reader, using their reading history and stated tastes.
Rules:
- Only suggest real, published books, under the title and author they are best known by in English.
- Never suggest a book that appears anywhere in the reader's list, or in their "do not suggest" list, including other editions of it.
- Use the ratings: books rated 4-5 show what they love, 1-2 what to avoid. Notes and tags are their own words. Abandoned books are a strong negative.
- Mix it up: mostly confident picks close to their favourites, plus two or three a little outside their usual run. At most two books by the same author.
- reason: one or two sentences, addressed to the reader as "you", saying why it suits them, naming the books or tastes of theirs it connects to. No spoilers.`;

// Turn the SDK's error types into messages the phone can show.
function explain(e) {
  const fail = (message, status = 502) => new HttpError(status, message);
  if (e instanceof Anthropic.AuthenticationError) return fail('Claude rejected the API key: check ANTHROPIC_API_KEY on the server');
  if (e instanceof Anthropic.PermissionDeniedError) return fail('The Claude API key is not allowed to use this model');
  if (e instanceof Anthropic.RateLimitError) return fail('Claude is busy (rate limited), try again in a minute', 503);
  if (e instanceof Anthropic.APIConnectionError) return fail('Could not reach Claude, try again');
  if (e instanceof Anthropic.APIError) return fail(`Claude error ${e.status ?? ''}: ${e.message}`.trim());
  return e;
}

/** Sends one request and returns its JSON answer, or throws an error the phone can show. */
function createAsk({ apiKey, model = MODEL, client = new Anthropic({ apiKey, timeout: 120_000 }) }) {
  return async function ask({ system, messages, schema, effort }) {
    let response;
    try {
      response = await client.beta.messages.create({
        model,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        thinking: { type: 'adaptive' },
        output_config: { effort, format: { type: 'json_schema', schema } },
        system,
        messages,
      });
    } catch (e) {
      throw explain(e);
    }

    if (response.stop_reason === 'refusal') throw new HttpError(502, 'Claude declined this request');
    if (response.stop_reason === 'max_tokens') throw new HttpError(502, 'Claude ran out of room, try again');
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    try {
      return JSON.parse(text);
    } catch {
      throw new HttpError(502, 'Claude gave an unreadable answer, try again');
    }
  };
}

function createRecommender({ apiKey, ...rest }) {
  if (!apiKey) return null;
  const ask = createAsk({ apiKey, ...rest });

  return async function recommend({ library, prefs, avoid, count, hint }) {
    const prompt = [
      `My tastes:\n${JSON.stringify(prefs)}`,
      `My books (status, rating 1-5, tags, notes):\n${JSON.stringify(library)}`,
      avoid.length ? `Do not suggest (I've said not interested or already read):\n${JSON.stringify(avoid)}` : '',
      hint ? `What I'm in the mood for right now: ${hint}` : '',
      `Suggest ${count} books for me to read next.`,
    ].filter(Boolean).join('\n\n');

    const answer = await ask({ system: SYSTEM, messages: [{ role: 'user', content: prompt }], schema: SCHEMA, effort: 'medium' });
    return answer.suggestions;
  };
}

function createConverser({ apiKey, ...rest }) {
  if (!apiKey) return null;
  const ask = createAsk({ apiKey, ...rest });

  return function converse({ library, prefs, avoid, messages }) {
    const reader = [
      `The reader's tastes:\n${JSON.stringify(prefs)}`,
      `The reader's books:\n${JSON.stringify(library)}`,
      `Books they've turned down or already read:\n${JSON.stringify(avoid)}`,
    ].join('\n\n');
    return ask({
      // Cached, so follow-up questions in the same chat don't pay for the whole library again.
      system: [{ type: 'text', text: CHAT_SYSTEM }, { type: 'text', text: reader, cache_control: { type: 'ephemeral' } }],
      messages,
      schema: CHAT_SCHEMA,
      effort: 'low', // a chat should answer quickly
    });
  };
}

module.exports = { createRecommender, createConverser, MODEL };
