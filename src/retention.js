import { one } from './db.js';
export const hasRetainedRecords = id => !!one('SELECT 1 FROM kyc_cases WHERE customer_id=? UNION ALL SELECT 1 FROM sandbox_accounts WHERE owner_id=? UNION ALL SELECT 1 FROM sandbox_requests WHERE customer_id=? UNION ALL SELECT 1 FROM sandbox_positions WHERE customer_id=? UNION ALL SELECT 1 FROM sandbox_loans WHERE customer_id=? LIMIT 1',id,id,id,id,id);
