/**
 * Where the money system meets work done elsewhere: published plan results and documents to sign.
 * Each one has a safe answer until the other part connects itself: no results, and nothing to sign.
 */
export const links = {
  /** Set to true by the part that connects itself. Plans stay closed without results, because money in them could never earn or be paid out. */
  resultsOn: false, papersOn: false,
  /** Published monthly results of a plan, oldest first: [{ month: 'YYYY-MM', net: '-1.250000', id }]. A month without a result is left out. */
  results: (_planSlug) => [],
  /** Sends the agreement for an investment or a loan. Runs inside a transaction. Returns true when the customer has something to sign. */
  paper: (_event, _customerId, _words, _key) => false,
  signed: (_event, _key) => true,
  /** The investment or loan was cancelled, so its agreement must no longer be signed. */
  dropPaper: (_event, _key, _why) => {},
  /** Refuses with a reason when the customer has not signed the sign-up documents. Call it outside a transaction. */
  cleared: (_customerId) => {},
};
