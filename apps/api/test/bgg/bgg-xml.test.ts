import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BggResponseError,
  parseSearch,
  parseThings,
} from '../../src/infrastructure/bgg/bgg-xml.js';

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/bgg/${name}`, import.meta.url), 'utf8');

describe('parseSearch', () => {
  it('reads hits, decoding entities and skipping items without an ID', () => {
    expect(parseSearch(fixture('search-brass.xml'))).toEqual([
      { bggId: 224517, name: 'Brass: Birmingham', year: 2018 },
      { bggId: 28720, name: 'Brass', year: 2007 },
      { bggId: 400001, name: "Brass & Brawn: The 'Smith's Guild", year: null },
    ]);
  });

  it('reads an empty result', () => {
    expect(parseSearch(fixture('search-empty.xml'))).toEqual([]);
  });

  it.each(['<html>Down for maintenance</html>', '<items><item'])('rejects %j', (xml) => {
    expect(() => parseSearch(xml)).toThrow(BggResponseError);
  });
});

describe('parseThings', () => {
  it('reads details, treating 0 as unknown and keeping only safe image URLs', () => {
    expect(parseThings(fixture('thing-brass.xml'))).toEqual([
      {
        bggId: 224517,
        name: 'Brass: Birmingham',
        year: 2018,
        minPlayers: 2,
        maxPlayers: 4,
        minPlaytime: 60,
        maxPlaytime: 120,
        weight: 3.8746,
        thumbnailUrl: 'https://cf.geekdo-images.com/x3zxjr-Vw5iU4yDPg70Jgw__thumb/img/brass.jpg',
        imageUrl: 'https://cf.geekdo-images.com/x3zxjr-Vw5iU4yDPg70Jgw__original/img/brass.jpg',
      },
      {
        bggId: 999001,
        name: 'Tom & Jerry', // the primary name, wherever it is listed
        year: null,
        minPlayers: null,
        maxPlayers: null,
        minPlaytime: 45, // falls back to playingtime
        maxPlaytime: 45,
        weight: null,
        thumbnailUrl: null,
        imageUrl: null,
      },
      expect.objectContaining({ bggId: 188, year: -2200, thumbnailUrl: null }),
    ]);
  });
});
