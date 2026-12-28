/** The kinds of business that a search without a key offers, and how OpenStreetMap marks each one. */
export const TRADES = {
  adviser: ['Financial advisers', ['office=financial_advisor', 'office=financial', 'office=financial_services']],
  accountant: ['Accountants and tax advisers', ['office=accountant', 'office=tax_advisor']],
  insurance: ['Insurance offices', ['office=insurance']],
  lawyer: ['Law firms', ['office=lawyer', 'office=notary']],
  estate: ['Estate agents', ['office=estate_agent']],
  it: ['IT and software companies', ['office=it', 'office=telecommunication', 'shop=computer']],
  consulting: ['Consultants and company offices', ['office=consulting', 'office=company']],
  marketing: ['Advertising and marketing', ['office=advertising_agency', 'office=marketing']],
  travel: ['Travel agencies', ['shop=travel_agency', 'office=travel_agent']],
  hotel: ['Hotels', ['tourism=hotel', 'tourism=guest_house']],
  restaurant: ['Restaurants and cafes', ['amenity=restaurant', 'amenity=cafe']],
  cars: ['Car dealers', ['shop=car']],
  jewellery: ['Jewellers', ['shop=jewelry']],
  electronics: ['Electronics shops', ['shop=electronics', 'shop=mobile_phone']],
  builder: ['Building trades', ['craft=builder', 'office=construction_company', 'craft=electrician', 'craft=plumber']],
  logistics: ['Transport and logistics', ['office=logistics', 'office=moving_company']],
};
export const tradeName = (k) => TRADES[k]?.[0] || '';
