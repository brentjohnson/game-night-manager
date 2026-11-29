/** A game the fake BGG server knows. Mirrors the parts of XML API2 the app reads. */
export interface FakeBggGame {
  bggId: number;
  name: string;
  /** Alternate (e.g. translated) names; BGG search matches these too. */
  alternates?: string[];
  year: number;
  minPlayers: number;
  maxPlayers: number;
  minPlaytime: number;
  maxPlaytime: number;
  weight: number;
  type?: 'boardgame' | 'boardgameexpansion';
}

/**
 * Well-known games with their real BGG IDs and approximate details, so the app behaves the same
 * once the real API is switched on. Values of 0 stand for "unknown", as on BGG.
 */
// prettier-ignore
export const FAKE_BGG_CATALOG: FakeBggGame[] = [
  { bggId: 13, name: 'CATAN', alternates: ['Catan', 'Die Siedler von Catan', 'The Settlers of Catan'], year: 1995, minPlayers: 3, maxPlayers: 4, minPlaytime: 60, maxPlaytime: 120, weight: 2.29 },
  { bggId: 926, name: 'CATAN: Seafarers', alternates: ['Die Seefahrer von Catan'], year: 1997, minPlayers: 3, maxPlayers: 4, minPlaytime: 60, maxPlaytime: 120, weight: 2.4, type: 'boardgameexpansion' },
  { bggId: 822, name: 'Carcassonne', year: 2000, minPlayers: 2, maxPlayers: 5, minPlaytime: 30, maxPlaytime: 45, weight: 1.89 },
  { bggId: 9209, name: 'Ticket to Ride', alternates: ['Zug um Zug'], year: 2004, minPlayers: 2, maxPlayers: 5, minPlaytime: 30, maxPlaytime: 60, weight: 1.82 },
  { bggId: 14996, name: 'Ticket to Ride: Europe', year: 2005, minPlayers: 2, maxPlayers: 5, minPlaytime: 30, maxPlaytime: 60, weight: 1.92 },
  { bggId: 30549, name: 'Pandemic', year: 2008, minPlayers: 2, maxPlayers: 4, minPlaytime: 45, maxPlaytime: 45, weight: 2.4 },
  { bggId: 36218, name: 'Dominion', year: 2008, minPlayers: 2, maxPlayers: 4, minPlaytime: 30, maxPlaytime: 30, weight: 2.35 },
  { bggId: 2651, name: 'Power Grid', alternates: ['Funkenschlag'], year: 2004, minPlayers: 2, maxPlayers: 6, minPlaytime: 120, maxPlaytime: 120, weight: 3.26 },
  { bggId: 28720, name: 'Brass: Lancashire', alternates: ['Brass'], year: 2007, minPlayers: 2, maxPlayers: 4, minPlaytime: 60, maxPlaytime: 120, weight: 3.86 },
  { bggId: 224517, name: 'Brass: Birmingham', year: 2018, minPlayers: 2, maxPlayers: 4, minPlaytime: 60, maxPlaytime: 120, weight: 3.87 },
  { bggId: 68448, name: '7 Wonders', year: 2010, minPlayers: 2, maxPlayers: 7, minPlaytime: 30, maxPlaytime: 30, weight: 2.32 },
  { bggId: 148228, name: 'Splendor', year: 2014, minPlayers: 2, maxPlayers: 4, minPlaytime: 30, maxPlaytime: 30, weight: 1.79 },
  { bggId: 162886, name: 'Spirit Island', year: 2017, minPlayers: 1, maxPlayers: 4, minPlaytime: 90, maxPlaytime: 120, weight: 4.08 },
  { bggId: 167791, name: 'Terraforming Mars', year: 2016, minPlayers: 1, maxPlayers: 5, minPlaytime: 120, maxPlaytime: 120, weight: 3.26 },
  { bggId: 174430, name: 'Gloomhaven', year: 2017, minPlayers: 1, maxPlayers: 4, minPlaytime: 60, maxPlaytime: 120, weight: 3.91 },
  { bggId: 178900, name: 'Codenames', year: 2015, minPlayers: 2, maxPlayers: 8, minPlaytime: 15, maxPlaytime: 15, weight: 1.23 },
  { bggId: 199792, name: 'Everdell', year: 2018, minPlayers: 1, maxPlayers: 4, minPlaytime: 40, maxPlaytime: 80, weight: 2.81 },
  { bggId: 230802, name: 'Azul', year: 2017, minPlayers: 2, maxPlayers: 4, minPlaytime: 30, maxPlaytime: 45, weight: 1.76 },
  { bggId: 237182, name: 'Root', year: 2018, minPlayers: 2, maxPlayers: 4, minPlaytime: 60, maxPlaytime: 90, weight: 3.79 },
  { bggId: 266192, name: 'Wingspan', year: 2019, minPlayers: 1, maxPlayers: 5, minPlaytime: 40, maxPlaytime: 70, weight: 2.48 },
  { bggId: 295947, name: 'Cascadia', year: 2021, minPlayers: 1, maxPlayers: 4, minPlaytime: 30, maxPlaytime: 45, weight: 1.84 },
  { bggId: 342942, name: 'Ark Nova', year: 2021, minPlayers: 1, maxPlayers: 4, minPlaytime: 90, maxPlaytime: 150, weight: 3.77 },
  { bggId: 188, name: 'Go', year: -2200, minPlayers: 2, maxPlayers: 2, minPlaytime: 30, maxPlaytime: 180, weight: 3.96 },
  { bggId: 39856, name: 'Dixit', year: 2008, minPlayers: 3, maxPlayers: 6, minPlaytime: 30, maxPlaytime: 30, weight: 1.2 },
  { bggId: 12333, name: 'Twilight Struggle', year: 2005, minPlayers: 2, maxPlayers: 2, minPlaytime: 120, maxPlaytime: 180, weight: 3.6 },
  { bggId: 1, name: 'Die Macher', year: 1986, minPlayers: 3, maxPlayers: 5, minPlaytime: 240, maxPlaytime: 240, weight: 4.32 },
  { bggId: 999001, name: 'Tom & Jerry’s "Cheese" Chase', year: 0, minPlayers: 0, maxPlayers: 0, minPlaytime: 0, maxPlaytime: 0, weight: 0 },
];
