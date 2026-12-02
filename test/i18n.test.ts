import {describe, expect, it} from 'vitest';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {EN} from '../src/i18n-en';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('English translations', () => {
  it('covers every t() call in the app and every server error message', () => {
    const keys = new Set<string>();
    for (const file of files('src')) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(/(?<![\w.])t\('((?:[^'\\]|\\.)*)'|(?<![\w.])t\("((?:[^"\\]|\\.)*)"/g)) {
        keys.add((match[1] ?? match[2]).replace(/\\'/g, "'"));
      }
    }
    for (const file of files('worker')) {
      for (const match of readFileSync(file, 'utf8').matchAll(/HttpError\(\d+, '((?:[^'\\]|\\.)*)'\)/g)) keys.add(match[1]);
    }
    const missing = [...keys].filter(key => !(key in EN));
    expect(missing).toEqual([]);
    expect(keys.size).toBeGreaterThan(400);
  });

  it('keeps placeholders in both languages', () => {
    for (const [vi, en] of Object.entries(EN)) {
      const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort().join(',');
      expect(names(en), vi).toBe(names(vi));
    }
  });
});
