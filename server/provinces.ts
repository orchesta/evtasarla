import list from '../app/data/provinces.json' with { type: 'json' };

/** plate number -> name, for the province pages and link cards */
export const provinces: ReadonlyMap<number, string> = new Map(list.map(p => [p.plate, p.name]));
