import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAlert, hashText } from '../services/alertParserService.js';

test('UPI debit', () => {
  const r = parseAlert('Rs. 450.00 debited from your account for UPI payment to Zomato on 26-10-2026.');
  assert.equal(r.ok, true);
  assert.deepEqual([r.data.type, r.data.amount, r.data.merchant, r.data.category, r.data.date, r.data.paymentMethod], ['expense', 450, 'Zomato', 'Food', '2026-10-26', 'UPI']);
});
test('card spend', () => {
  const r = parseAlert('INR 1,200 spent on your card at AMAZON on 26 Oct 2026.');
  assert.deepEqual([r.data.type, r.data.amount, r.data.merchant, r.data.category, r.data.date], ['expense', 1200, 'AMAZON', 'Shopping', '2026-10-26']);
});
test('salary credit', () => {
  const r = parseAlert('Salary credited: Rs 35000.');
  assert.deepEqual([r.data.type, r.data.amount, r.data.category], ['income', 35000, 'Salary']);
});
test('refund', () => {
  const r = parseAlert('Refund of Rs 499 from Amazon has been credited to your card.');
  assert.equal(r.data.type, 'refund');
  assert.equal(r.data.amount, 499);
});
test('parse failure and stable hash', () => {
  assert.equal(parseAlert('Hello, your OTP is 123456').ok, false);
  assert.equal(parseAlert('').ok, false);
  assert.equal(hashText('A  b'), hashText(' a b '));
});

import { parseReference, parseAccountLast4 } from '../services/alertParserService.js';

test('reference number and account digits are extracted', () => {
  const r = parseAlert('Rs.450.00 debited from A/c XX1234 on 26-10-26 to VPA zomato@okaxis. UPI Ref No 629801234567.');
  assert.equal(r.ok, true);
  assert.equal(r.reference, '629801234567');
  assert.equal(r.accountLast4, '1234');
  assert.equal(r.data.merchant, 'zomato');
  assert.equal(r.signals, true);
});
test('words are not mistaken for reference numbers', () => {
  assert.equal(parseReference('Your transaction successful. Thank you'), null);
  assert.equal(parseReference('UTR: HDFCR52026102612345 credited'), 'HDFCR52026102612345');
  assert.equal(parseAccountLast4('Card ending 4321 used'), '4321');
});
test('promotional text has no transaction signals; fallback date is used when none is in the text', () => {
  assert.equal(parseAlert('Flat Rs 500 off on your first order!').signals, false);
  const r = parseAlert('Rs 100 debited from your account at Cafe.', { fallbackDate: '2026-03-04' });
  assert.equal(r.data.date, '2026-03-04');
  assert.equal(r.dateDetected, false);
});
