// DEVELOPMENT TOOL ONLY. Simulates the Android companion app talking to your backend, so you can test the
// phone-SMS pipeline without a phone. It sends 3 made-up sample messages. THIS IS NOT REAL SMS READING.
// Usage:  1) In the web app: Auto Import > Phone SMS > "Generate pairing code"
//         2) npm run sms:simulate -- CODE     (backend must be running)
const [code, base = 'http://localhost:4000'] = process.argv.slice(2);
if (!code) { console.error('Usage: npm run sms:simulate -- <PAIRING_CODE> [backendUrl]'); process.exit(1); }
const j = async (path, opts) => { const r = await fetch(base + '/api/sms' + path, opts); const b = await r.json(); if (!r.ok) throw new Error(b.error); return b; };
const { token } = await j('/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name: 'Simulated device (test)' }) });
const now = Date.now();
const messages = [
  { id: 1, sender: 'VM-HDFCBK', receivedAt: now - 3600e3, body: 'Rs.450.00 debited from A/c XX1234 on 26-10-26 to VPA zomato@okaxis. UPI Ref No 629801234567.' },
  { id: 2, sender: 'AX-SBIINB', receivedAt: now - 7200e3, body: 'Salary of INR 35,000.00 credited to your A/c XX9876. Ref No SAL2610000123.' },
  { id: 3, sender: 'AX-PROMO', receivedAt: now - 9000e3, body: 'Hurry! Flat 50% off on all orders. Use code SAVE50.' },
];
console.log(await j('/ingest', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ messages }) }));
console.log('Open the web app > Auto Import > Phone SMS to review the queued messages.');
