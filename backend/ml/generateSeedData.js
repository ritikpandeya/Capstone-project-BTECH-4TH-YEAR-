// Generates the SYNTHETIC seed training set (ml/data/seed_training.tsv) from merchant and phrase lists.
// Deterministic: running it again reproduces the same file.   Usage: npm run ml:generate
import fs from 'node:fs';
import { SEED_PATH } from './dataset.js';

const DATA = {
  Food: [
    ['Zomato', 'Swiggy', "Domino's Pizza", "McDonald's", 'KFC', 'Burger King', 'Starbucks', 'Cafe Coffee Day', "Haldiram's", 'Barbeque Nation', 'BigBasket', 'Blinkit', 'Zepto', 'Instamart', 'Chai Point', 'Subway', 'Pizza Hut', 'Behrouz Biryani', 'Faasos', 'Dunkin Donuts', 'Reliance Fresh', 'DMart Ready', "Nature's Basket", 'Baskin Robbins'],
    ['Dinner', 'Lunch', 'Breakfast', 'Groceries', 'Food order', 'Pizza', 'Biryani', 'Coffee', 'Snacks', 'Restaurant bill', 'Vegetables and fruits', 'Milk and bread', 'Ice cream', 'Tiffin', 'Weekend brunch', 'Office canteen', 'Sweets', 'Takeaway'],
  ],
  Shopping: [
    ['Amazon', 'Flipkart', 'Myntra', 'Ajio', 'Meesho', 'Nykaa', 'Decathlon', 'Croma', 'Reliance Digital', 'Lifestyle', 'Westside', 'Pantaloons', 'Zara', 'H&M', 'Snapdeal', 'Shoppers Stop', 'IKEA', 'Urban Ladder', 'Lenskart', 'Max Fashion', 'FirstCry', 'Bata'],
    ['Clothes', 'Shoes', 'Headphones', 'Online order', 'Electronics', 'Gift', 'Furniture', 'Mobile cover', 'Kitchen items', 'Backpack', 'Sunglasses', 'Watch', 'Shopping', 'Home decor', 'Sneakers', 'Laptop bag'],
  ],
  Transport: [
    ['Uber', 'Ola', 'Rapido', 'Delhi Metro', 'DMRC', 'BMTC', 'Indian Oil', 'HP Petrol Pump', 'Bharat Petroleum', 'Shell', 'FASTag', 'Namma Yatri', 'BluSmart', 'inDrive', 'Mumbai Metro', 'Yulu', 'Bounce'],
    ['Cab ride', 'Auto fare', 'Petrol', 'Fuel', 'Metro recharge', 'Bus pass', 'Parking', 'Toll', 'Bike service', 'Ride to office', 'Taxi fare', 'Diesel'],
  ],
  Entertainment: [
    ['Netflix', 'Spotify', 'Amazon Prime Video', 'Disney Hotstar', 'BookMyShow', 'PVR Cinemas', 'INOX', 'YouTube Premium', 'SonyLIV', 'Zee5', 'Steam', 'PlayStation Store', 'Apple Music', 'Gaana', 'JioCinema', 'Dream11', 'Audible', 'Gaming zone'],
    ['Movie tickets', 'Subscription', 'Streaming', 'Concert', 'Game purchase', 'Monthly OTT', 'Music subscription', 'Cinema', 'Comedy show', 'Bowling', 'Movie night'],
  ],
  Bills: [
    ['BSES', 'Tata Power', 'Airtel', 'Jio', 'Vi Vodafone', 'BSNL', 'ACT Fibernet', 'Mahanagar Gas', 'Indane Gas', 'Adani Electricity', 'Municipal Corporation', 'LIC', 'HDFC Life', 'Star Health Insurance', 'Housing Society', 'Landlord', 'PhonePe Recharge', 'Paytm Bill Pay', 'Tata Play', 'Water Board'],
    ['Electricity bill', 'Mobile recharge', 'Broadband', 'House rent', 'Gas cylinder', 'Water bill', 'Insurance premium', 'Maintenance charges', 'DTH recharge', 'Postpaid bill', 'Credit card bill payment', 'Society maintenance', 'Rent'],
  ],
  Healthcare: [
    ['Apollo Pharmacy', '1mg', 'PharmEasy', 'Practo', 'Medplus', 'Netmeds', 'Fortis Hospital', 'Max Healthcare', 'Dr Lal PathLabs', 'Thyrocare', 'Manipal Hospital', 'Wellness Forever', 'Healthians', 'Narayana Health', 'Eye Care Clinic', 'Dental Clinic'],
    ['Medicines', 'Doctor consultation', 'Lab test', 'Pharmacy', 'Dental checkup', 'Hospital bill', 'Blood test', 'Vitamins', 'Health checkup', 'Physiotherapy', 'Prescription'],
  ],
  Education: [
    ['Udemy', 'Coursera', "Byju's", 'Unacademy', 'upGrad', 'edX', 'Vedantu', 'Physics Wallah', 'Simplilearn', 'College Fees', 'School Fees', 'Crossword Bookstore', 'NPTEL', 'LinkedIn Learning', 'DataCamp', 'University Registrar', 'Exam Fees'],
    ['Course fee', 'Tuition', 'Online course', 'Books', 'Exam fee', 'Semester fees', 'Certification', 'Coaching', 'Study material', 'Textbooks', 'Workshop registration'],
  ],
  Travel: [
    ['IRCTC', 'MakeMyTrip', 'Goibibo', 'Cleartrip', 'IndiGo', 'Air India', 'SpiceJet', 'Vistara', 'RedBus', 'OYO Rooms', 'Booking.com', 'Airbnb', 'Yatra', 'EaseMyTrip', 'Taj Hotels', 'Lemon Tree Hotels', 'Treebo', 'Akasa Air', 'Ixigo'],
    ['Flight ticket', 'Train ticket', 'Hotel booking', 'Bus ticket', 'Holiday package', 'Trip to Goa', 'Resort stay', 'Visa fee', 'Travel insurance', 'Weekend getaway', 'Airfare'],
  ],
  Other: [
    ['ATM', 'Cash Withdrawal', 'Rahul', 'Priya', 'Friend', 'Charity Trust', 'Temple Trust', 'Bank Charges', 'Post Office', 'Neha', 'Family', 'Unknown Merchant', 'Courier Services'],
    ['ATM withdrawal', 'Cash withdrawal', 'Money transfer', 'Sent to friend', 'Donation', 'Miscellaneous', 'Transfer to family', 'Bank charges', 'Payment', 'Gift to cousin', 'Charity donation', 'Pocket money', 'Courier charges', 'Repayment to friend'],
  ],
};

let s = 12345;
const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const num = () => String(100000 + Math.floor(rnd() * 899999));
const CITIES = ['DELHI', 'MUMBAI', 'BANGALORE', 'PUNE', 'CHENNAI', 'HYDERABAD', 'KOLKATA', 'JAIPUR'];
const typo = (m) => (rnd() < 0.1 && m.length > 4 ? m.slice(0, 2) + m.slice(3) : m);

const rows = new Set();
for (const [category, [merchants, descs]] of Object.entries(DATA)) {
  let made = 0;
  let guard = 0;
  while (made < 130 && guard++ < 5000) {
    const m = typo(pick(merchants)), d = pick(descs);
    const variants = [
      ['', d], [m, ''], [m, d], ['', `UPI-${m.toUpperCase().replace(/\s/g, '')}-${num()}@okicici`],
      ['', `POS ${num()} ${m.toUpperCase()} ${pick(CITIES)}`], [m, `Payment to ${m}`], ['', `${d} at ${m}`], [m, `${d} ${num()}`],
    ];
    const [mm, dd] = pick(variants);
    const line = `${category}\t${mm}\t${dd}`;
    if (!rows.has(line)) { rows.add(line); made++; }
  }
}
fs.writeFileSync(SEED_PATH, 'category\tmerchant\tdescription\n' + [...rows].join('\n') + '\n');
console.log(`Wrote ${rows.size} synthetic examples to ${SEED_PATH}`);
