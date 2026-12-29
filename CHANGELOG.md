# Changelog

Newest first. Dates are when the change went to `main`, which publishes the site.

## 29 December 2026

### Added
- **One seat, several riders in a row.** On All Hyderabad and Ride now trips, a seat is taken only for the part of the way a rider uses. When they get off, or for the part before they get on, someone else can book the same seat.
- After a drop-off, the Live trip page shows where the seat is free and who is waiting on the rest of the way, with a button to offer them the seat.
- All Hyderabad rides show the driver's real start and end, such as an office, with the walking distance to it. Drivers can turn this off, for example for their home.
- An Edit button on All Hyderabad rides. The places, day, time, vehicle, seats and price can all change while nobody has asked for a seat.
- This changelog.

### Changed
- Once a rider has joined, a ride can't be edited at all. The driver can message the rider, or cancel.
- All Hyderabad rides take riders until the expected arrival, not only for the first 30 minutes.
- New Offer a ride form, with a line above the button that says exactly what will be posted.
- Shorter cards on My rides, with one main button and a menu for the rest.
- New layout with four tabs: Home, My rides, Chats and Profile.

### To publish by hand
- `firestore.rules` changed. Until it is published, new rides still show the nearest known place, a seat can only be filled again after the drop-off and not booked ahead, and riders can join only for the first 30 minutes. Everything else works.
