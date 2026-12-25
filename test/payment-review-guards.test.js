import test from 'node:test';
import assert from 'node:assert/strict';
import { assertOrderOwner, checkOutcome } from '../src/payment-review-guards.js';

test('a repeated reference must match the owner and every order term', () => {
  const row = {customer_id: 7, order_id:'a', price_amount:'100', price_currency:'usd', pay_currency:'btc'};
  const request = {orderId:'a', priceAmount:'100', priceCurrency:'USD', payCurrency:'BTC'};
  assertOrderOwner(row,7,request);
  assert.throws(()=>assertOrderOwner(row,8,request), /unavailable/);
  for (const change of [{orderId:'b'}, {priceAmount:'101'}, {priceCurrency:'eur'}, {payCurrency:'eth'}])
    assert.throws(()=>assertOrderOwner(row,7,{...request,...change}), /unavailable/);
});

test('outcome observations preserve decimal text and reject ambiguous numeric input',()=>{
  const inspect = outcomeAmount => checkOutcome({outcomeAmount,outcomeCurrency:'ETH'});
  for (const amount of ['0.000000000000000001','1','12.300000000000000001'])
    assert.deepEqual(inspect(amount),{amount,currency:'eth'});
  for (const bad of [1,0.1,NaN,Infinity,undefined,'0.0','-1','1e3','1.2.3'])
    assert.throws(()=>inspect(bad),/manual review/);
});
