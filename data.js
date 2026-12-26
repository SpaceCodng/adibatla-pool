// Sample data only. People, phone numbers and UPI IDs are made up
// (Indian mobiles never start with 0, so these numbers can't reach anyone).

// Stops in order from LB Nagar. min = approximate minutes from LB Nagar.
// CHECK: confirm stop names and timings on the real road before launch.
const STOPS = [
  { name: 'LB Nagar Metro', min: 0 },
  { name: 'Sagar Ring Road', min: 6 },
  { name: 'Hastinapuram', min: 11 },
  { name: 'BN Reddy Nagar', min: 16 },
  { name: 'Injapur', min: 23 },
  { name: 'Turkayamjal', min: 29 },
  { name: 'Ragannaguda', min: 35 },
  { name: 'Adibatla IT corridor', min: 48 },
];

// Highest cost share allowed per seat, so rides stay cost sharing and not profit.
// bigCar applies to cars offering 5 or 6 seats.
const MAX_COST = { car: 50, bike: 40, bigCar: 35 };

const PEOPLE = {
  kiran:  { name: 'Kiran',  woman: false, phone: '00000 00001', upi: 'kiran@example',  stars: 4.6, n: 11 },
  divya:  { name: 'Divya',  woman: true,  phone: '00000 00002', upi: 'divya@example',  stars: 4.9, n: 8 },
  asha:   { name: 'Asha',   woman: true,  phone: '00000 00003', upi: 'asha@example',   stars: 4.8, n: 34 },
  ravi:   { name: 'Ravi',   woman: false, phone: '00000 00004', upi: 'ravi@example',   stars: 4.5, n: 21 },
  imran:  { name: 'Imran',  woman: false, phone: '00000 00005', upi: 'imran@example',  stars: 4.7, n: 40 },
  sneha:  { name: 'Sneha',  woman: true,  phone: '00000 00006', upi: 'sneha@example',  stars: 4.9, n: 17 },
  joseph: { name: 'Joseph', woman: false, phone: '00000 00007', upi: 'joseph@example', stars: 4.2, n: 9 },
  farah:  { name: 'Farah',  woman: true,  phone: '00000 00008', upi: 'farah@example',  stars: 0,   n: 0 },
};

// dir: 'out' = to Adibatla, 'back' = to LB Nagar.
// home = index of the LB Nagar-side stop where the driver starts (out) or ends (back).
// time = departure from the driver's first stop. days: 1 = Monday ... 5 = Friday.
const SAMPLE_RIDES = [
  { id: 'r1', driver: 'imran',  dir: 'out',  vehicle: 'car',  model: 'White Baleno',   home: 0, time: '07:40', days: [1,2,3,4,5], seats: 3, cost: 50, women: false, note: 'I leave on time. AC on.' },
  { id: 'r2', driver: 'ravi',   dir: 'out',  vehicle: 'bike', model: 'Black Shine',    home: 0, time: '08:00', days: [1,2,3,4,5], seats: 1, cost: 30, women: false, helmet: true, note: 'Spare helmet is a medium.' },
  { id: 'r3', driver: 'asha',   dir: 'out',  vehicle: 'car',  model: 'Grey Swift',     home: 0, time: '08:15', days: [1,2,3,4,5], seats: 3, cost: 50, women: false, note: 'Meet at the metro pillar side, not the bus stop.' },
  { id: 'r4', driver: 'sneha',  dir: 'out',  vehicle: 'car',  model: 'Red i20',        home: 2, time: '08:30', days: [1,2,3,4,5], seats: 2, cost: 50, women: true,  note: '' },
  { id: 'r5', driver: 'joseph', dir: 'out',  vehicle: 'bike', model: 'Blue Access 125', home: 3, time: '08:45', days: [1,3,5],    seats: 1, cost: 25, women: false, helmet: false, note: 'Please bring your own helmet.' },
  { id: 'r6', driver: 'farah',  dir: 'out',  vehicle: 'car',  model: 'Silver WagonR',  home: 1, time: '09:10', days: [2,4],       seats: 3, cost: 50, women: false, note: 'New here, happy to split petrol.' },
  { id: 'r7', driver: 'joseph', dir: 'back', vehicle: 'bike', model: 'Blue Access 125', home: 3, time: '17:15', days: [1,3,5],    seats: 1, cost: 25, women: false, helmet: false, note: '' },
  { id: 'r8', driver: 'asha',   dir: 'back', vehicle: 'car',  model: 'Grey Swift',     home: 0, time: '17:45', days: [1,2,3,4,5], seats: 3, cost: 50, women: false, note: '' },
  { id: 'r9', driver: 'imran',  dir: 'back', vehicle: 'car',  model: 'White Baleno',   home: 0, time: '18:10', days: [1,2,3,4,5], seats: 3, cost: 50, women: false, note: 'I can wait 5 minutes if you message.' },
  { id: 'r10', driver: 'sneha', dir: 'back', vehicle: 'car',  model: 'Red i20',        home: 2, time: '18:20', days: [1,2,3,4,5], seats: 2, cost: 50, women: true,  note: '' },
  { id: 'r11', driver: 'ravi',  dir: 'back', vehicle: 'bike', model: 'Black Shine',    home: 0, time: '18:30', days: [1,2,3,4,5], seats: 1, cost: 30, women: false, helmet: true, note: '' },
];
