import { XMLParser } from 'fast-xml-parser';
import type { BggSearchHit, BggThing } from '../../application/ports/bgg-gateway.js';

/**
 * XML API2 parsing. BGG sends attributes for most values (`<minplayers value="2"/>`), uses 0 for
 * "unknown", and HTML-escapes names. Nothing outside this folder sees the XML.
 */
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseAttributeValue: false,
  parseTagValue: false,
  htmlEntities: true,
  isArray: (tagName) => tagName === 'item' || tagName === 'name',
});

type Attr = { value?: string } | undefined;
interface XmlName {
  type?: string;
  value?: string;
}
interface XmlItem {
  id?: string;
  type?: string;
  name?: XmlName[];
  yearpublished?: Attr;
  minplayers?: Attr;
  maxplayers?: Attr;
  minplaytime?: Attr;
  maxplaytime?: Attr;
  playingtime?: Attr;
  thumbnail?: string;
  image?: string;
  statistics?: { ratings?: { averageweight?: Attr } };
}

export class BggResponseError extends Error {
  override readonly name = 'BggResponseError';
}

function items(xml: string): XmlItem[] {
  let doc: { items?: { item?: XmlItem[] } | '' };
  try {
    doc = parser.parse(xml) as typeof doc;
  } catch (err) {
    throw new BggResponseError('BGG sent XML that could not be parsed.', { cause: err });
  }
  if (doc.items === undefined) throw new BggResponseError('BGG sent XML without <items>.');
  return doc.items === '' ? [] : (doc.items.item ?? []);
}

/** A positive number, or null for missing, zero or junk. */
function positive(attr: Attr): number | null {
  const n = Number(attr?.value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

const int = (attr: Attr) => {
  const n = positive(attr);
  return n === null ? null : Math.round(n);
};

/** Years can be negative (ancient games); 0 means unknown. */
function year(attr: Attr): number | null {
  const n = Number(attr?.value);
  return Number.isInteger(n) && n !== 0 ? n : null;
}

function httpUrl(text: string | undefined): string | null {
  const trimmed = text?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed.startsWith('//') ? `https:${trimmed}` : trimmed);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

const id = (item: XmlItem) => {
  const n = Number(item.id);
  return Number.isInteger(n) && n > 0 ? n : null;
};

/** `/search?type=boardgame` results. */
export function parseSearch(xml: string): BggSearchHit[] {
  return items(xml).flatMap((item) => {
    const bggId = id(item);
    const name = item.name?.[0]?.value?.trim();
    return bggId && name ? [{ bggId, name, year: year(item.yearpublished) }] : [];
  });
}

/** `/thing?stats=1` results, board games and expansions only. */
export function parseThings(xml: string): BggThing[] {
  return items(xml).flatMap((item) => {
    const bggId = id(item);
    if (!bggId || (item.type && !item.type.startsWith('boardgame'))) return [];
    const names = item.name ?? [];
    const name = (names.find((n) => n.type === 'primary') ?? names[0])?.value?.trim();
    if (!name) return [];
    const maxPlaytime = int(item.maxplaytime) ?? int(item.playingtime);
    return [
      {
        bggId,
        name,
        year: year(item.yearpublished),
        minPlayers: int(item.minplayers),
        maxPlayers: int(item.maxplayers),
        minPlaytime: int(item.minplaytime) ?? maxPlaytime,
        maxPlaytime,
        weight: positive(item.statistics?.ratings?.averageweight),
        thumbnailUrl: httpUrl(item.thumbnail),
        imageUrl: httpUrl(item.image),
      },
    ];
  });
}
