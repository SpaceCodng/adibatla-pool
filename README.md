# Hyderabad Pool

Share car and bike rides anywhere in Hyderabad, including LB Nagar to Adibatla, and split the petrol cost.

- **App:** https://adibatla-pool.web.app/ (opens `app/`). Needs a free account.
- **Demo:** https://adibatla-pool.web.app/demo/. Made-up people and rides, no account, saved only in your browser.

This is a small trial. It checks email addresses, not identity, licences or insurance.

## Code

- `app/` is the real app. It uses Firebase Authentication and Cloud Firestore.
- `demo/` is the demo.
- `data.js` holds the stops, approximate travel times and cost limits. If you change a cost limit or a stop time, change it in `firestore.rules` too.
- `firestore.rules` controls who can read and change data.
- `tests/` runs only against the local Firebase emulators. The commands are at the top of each file. `app-flow.js` covers planned rides, `now-flow.js` covers Find and Offer with Now chosen, `trip-flow.js` covers the live trip page (status, pickup code, map, location), `edit-flow.js` covers changing a posted ride, `refill-flow.js` covers place names and filling a seat again after a drop-off, `match-flow.js` covers swiping through rides on the map, `rules.test.mjs` covers the database rules, `home-flow.js` covers the ride cards on Home and the My rides tabs, `needs-flow.js` covers trips riders ask for, sharing a ride, the way back, the work badge and reports.
- `app/city.js` holds the All Hyderabad places, distances and times. Only add places at the end, and add them to `firestore.rules` too. `city-flow.js` tests this section.
- `app/config.js` holds the optional Google Maps key. Without one, the live trip map uses OpenStreetMap.
- The road drawn for a ride on Home comes from the public OSRM server (`router.project-osrm.org`), which allows light use only, at most one request a second. If it doesn't answer, the app draws a rough line instead.
- `app/landmarks.js` is a list of well-known names for the place search (OpenStreetMap data). It works when the online search does not.
- `app/road.js` holds the road line and stop positions for the map (OpenStreetMap data). `app/vendor/` holds Leaflet, the map library.
- `app/fonts/` holds the Overpass font (SIL Open Font License, see `OFL.txt`).

## Publishing

Every push to `main` publishes the website to Firebase Hosting (`.github/workflows/firebase-hosting-merge.yml`). Changes to `firestore.rules` are not included: test them, then run `npx firebase-tools deploy --only firestore`, or paste the file into the Firebase console under Firestore Database, Rules, and tap Publish.

`CHANGELOG.md` lists what changed and when. Add to it with every change that members or organisers would notice.
