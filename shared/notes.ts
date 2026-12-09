// Suggestions for the note field, learned from what was written before.
import type {Entry, EntryType} from './types';
import {fold} from './receipt';

export interface NoteSuggestion {note: string; categoryId: string; amount: number; uses: number}

const key = (text: string) => fold(text).replace(/\s+/g, ' ').trim();

/** Every distinct note of this type, with the category and amount it was last used with. Most used first. */
export function noteHistory(entries: Entry[], type: EntryType): NoteSuggestion[] {
  const byNote = new Map<string, NoteSuggestion & {last: number; score: number}>();
  const now = Date.now();
  for (const entry of entries) {
    const note = entry.note.trim();
    if (entry.type !== type || !note || note.length > 60) continue;
    const id = key(note);
    const item = byNote.get(id) ?? {note, categoryId: entry.categoryId, amount: entry.amount, uses: 0, last: 0, score: 0};
    item.uses++;
    // Recent use counts more: a note from today is worth about three from three months ago.
    item.score += 1 + 2 * Math.max(0, 1 - (now - entry.createdAt) / (90 * 86400_000));
    if (entry.createdAt >= item.last) Object.assign(item, {note, categoryId: entry.categoryId, amount: entry.amount, last: entry.createdAt});
    byNote.set(id, item);
  }
  return [...byNote.values()].sort((a, b) => b.score - a.score).map(({note, categoryId, amount, uses}) => ({note, categoryId, amount, uses}));
}

/**
 * Notes to offer while typing. With nothing typed yet, the favourites of the chosen category.
 * Otherwise notes containing what was typed, accents ignored, with word starts ranked first.
 */
export function suggestNotes(history: NoteSuggestion[], query: string, categoryId: string, count = 3): NoteSuggestion[] {
  const typed = key(query);
  if (!typed) return history.filter(item => item.categoryId === categoryId && item.uses >= 2).slice(0, count);
  const matches = history.filter(item => {
    const text = key(item.note);
    return text !== typed && text.includes(typed);
  });
  const startsWord = (item: NoteSuggestion) => (` ${key(item.note)}`).includes(` ${typed}`) ? 0 : 1;
  return matches.sort((a, b) => startsWord(a) - startsWord(b)).slice(0, count);
}

/** The category last used with exactly this note, if it was written before. */
export function categoryForNote(history: NoteSuggestion[], note: string): string | undefined {
  const typed = key(note);
  return typed ? history.find(item => key(item.note) === typed)?.categoryId : undefined;
}
