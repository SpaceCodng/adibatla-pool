# LB Nagar–Adibatla Pool

Share car and bike rides between LB Nagar and Adibatla, Hyderabad, and split the petrol cost.

- **App:** https://spacecodng.github.io/adibatla-pool/ (opens `app/`). Needs a free account.
- **Demo:** https://spacecodng.github.io/adibatla-pool/demo/. Made-up people and rides, no account, saved only in your browser.

This is a small trial. It checks email addresses, not identity, licences or insurance.

## Code

- `app/` is the real app. It uses Firebase Authentication and Cloud Firestore.
- `demo/` is the demo.
- `data.js` holds the stops, approximate travel times and cost limits. If you change a cost limit, change it in `firestore.rules` too.
- `firestore.rules` controls who can read and change data.
- `tests/` runs only against the local Firebase emulators. The commands are at the top of each file.
