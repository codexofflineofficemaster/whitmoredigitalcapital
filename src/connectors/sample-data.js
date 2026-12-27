/** Invented companies and people for practice. The addresses end in .example, and the numbers come from ranges that are set aside for films and books. */
const C = (id, name, country, type) => ({ ref: `C-${id}`, name, country, type, number: `SAMPLE-${id}`, website: `https://${name.toLowerCase().replace(/[^a-z]+/g, '-')}.example` });
export const COMPANIES = [
  C(101, 'Alder Bridge Advisers', 'GB', 'Financial adviser'), C(102, 'Penrose Wharf Planning', 'GB', 'Financial adviser'), C(103, 'Copper Lane Foods', 'GB', 'Food wholesale'),
  C(201, 'Lindenhof Beratung', 'DE', 'Financial adviser'), C(202, 'Nordkai Werkzeuge', 'DE', 'Machine tools'), C(301, 'Cabinet Rive Claire', 'FR', 'Financial adviser'), C(302, 'Atelier Montvert', 'FR', 'Furniture'),
  C(401, 'Sample Dune Partners', 'QA', 'Financial adviser'),
];
const P = (id, name, firm, job, email, phone) => ({ ref: `P-${id}`, name, firm: `C-${firm}`, job, profile: `https://profiles.example/${name.toLowerCase().replace(/\W+/g, '-')}`, email, phone });
export const PEOPLE = [
  P(1, 'Tessa Marlow', 101, 'Director', 'tessa.marlow@alder-bridge-advisers.example', '+44 7700 900101'), P(2, 'Idris Quill', 102, 'Partner manager', 'idris.quill@penrose-wharf-planning.example', ''),
  P(3, 'Joan Farrow', 103, 'Finance director', 'joan.farrow@copper-lane-foods.example', '+44 7700 900103'), P(4, 'Jonas Feldrand', 201, 'Managing director', 'jonas.feldrand@lindenhof-beratung.example', '+49 171 3920001'),
  P(5, 'Mila Osterkamp', 202, 'Head of finance', 'mila.osterkamp@nordkai-werkzeuge.example', '+49 171 3920002'), P(6, 'Lucie Garance', 301, 'Adviser', 'old-address@cabinet-rive-claire.example', '+33 6 39 98 01 01'),
  P(7, 'Omar Sample', 401, 'Director', 'omar.sample@sample-dune-partners.example', ''),
];
export const firmOf = (p) => COMPANIES.find((c) => c.ref === p.firm);
export const match = (words, ...texts) => String(words || '').toLowerCase().split(/\s+/).filter(Boolean).every((w) => texts.join(' ').toLowerCase().includes(w));
