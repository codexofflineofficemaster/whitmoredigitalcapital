/** Shared by the tests: takes a made-up customer through the whole identity check. Every name and picture here is invented. */
export const PICTURE = Buffer.concat([Buffer.from([255, 216, 255, 224, 0, 16]), Buffer.from('synthetic test picture only'), Buffer.from([255, 217])]);
export const PERSON = {
  first_names: 'Testa Quillon', last_name: 'Exampleson', born: '1980-02-03', birthplace: 'Lyon, France', nationality: 'FR', document_number: 'X1234567', document_country: 'FR', document_expires: '2031-05-06',
  address: '1 Example Street', city: 'Lyon', postcode: '69001', tax_country: 'FR', tax_number: '123', us_person: 'no', occupation: 'Teacher', funds: 'Salary or wages', funds_detail: 'Saved from my work as a teacher.', expected: 'Less than $1,000', public_role: 'no',
};
export const COMPANY = {
  ...PERSON, company_name: 'Quillon Orchard SAS', company_number: '900100', company_country: 'FR', company_started: '2015-01-02', company_address: '2 Example Street, Lyon', company_activity: 'Grows and sells apples', position: 'Director',
  p1_name: 'Testa Exampleson', p1_born: '1980-02-03', p1_nationality: 'FR', p1_role: 'both', p1_share: '60', p1_me: '1', p2_name: 'Orla Brindlewick', p2_born: '1975-06-07', p2_nationality: 'IE', p2_role: 'owner', p2_share: '40',
};
/** Import this only after DATA_DIR is set, because it opens the database. */
export async function identity() {
  const kyc = await import('../src/verification.js'), lists = await import('../src/sanctions.js'), { one } = await import('../src/db.js');
  const loadLists = (more = {}) => { for (const key of Object.keys(lists.SOURCES)) lists.loadList(key, more[key] || [{ ref: `${key}-1`, names: ['Zz Invented Placeholder'] }]); };
  const checksFor = (id) => Object.keys({ ...kyc.CHECKS, ...(one('SELECT kind FROM customers WHERE id=?', id).kind === 'company' ? kyc.COMPANY_CHECKS : {}) });
  /** Everything the customer does, up to sending it. */
  const apply = (id, answers) => {
    const c = kyc.startCase(id, 'passport', kyc.CONSENT_VERSION);
    kyc.saveDetails(id, c.id, answers || (one('SELECT kind FROM customers WHERE id=?', id).kind === 'company' ? COMPANY : PERSON));
    for (const k of kyc.requiredKinds(c)) kyc.storeEvidence(id, c.id, k, PICTURE);
    return kyc.submitCase(id, c.id);
  };
  const approve = (reviewer, id, answers) => { const c = apply(id, answers); kyc.decideCase(reviewer, c.id, 'approved', checksFor(id), 'Approved for a test', 'low'); return c.id; };
  return { kyc, lists, loadLists, checksFor, apply, approve };
}
