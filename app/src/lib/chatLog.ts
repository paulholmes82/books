// The chat as it's kept on the phone, and as it's sent to Claude.
import type { ChatBook, ChatMessage } from './api';

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
  books?: ChatBook[];
}

const KEEP = 60;

export function toMessages(turns: ChatTurn[]): ChatMessage[] {
  return turns.map((t) => {
    if (t.role === 'user') return { role: 'user', content: t.text };
    // The books are shown as cards: name them here, so "the second one" makes sense to Claude.
    const books = (t.books ?? []).map((b, i) => `${i + 1}. ${b.book.title} by ${b.book.authors[0] ?? 'unknown'}`).join('\n');
    return { role: 'assistant', content: [t.text, books && `Books I recommended:\n${books}`].filter(Boolean).join('\n\n') };
  });
}

export const pack = (turns: ChatTurn[]) => JSON.stringify(turns.slice(-KEEP));

export function unpack(raw: string | null): ChatTurn[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((t) => t && (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string') : [];
  } catch {
    return [];
  }
}
