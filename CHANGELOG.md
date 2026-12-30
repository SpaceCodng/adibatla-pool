# Changelog

Newest first. Dates are when the change went to `main`, which publishes the site.

## 30 December 2026

### Added
- **Ask drivers for this trip.** When no ride fits, a rider can leave the trip: two places, days and a time, for up to 4 weeks. Drivers see it on Offer a ride without a name, and can tap it to fill in the form. A ride that fits shows at the top of the rider's Home.
- **Share ride.** Drivers can send a link to their office or apartment group. A new member who opens it lands on that ride after signing up.
- **Offer the way back** from the menu of a posted ride.
- **Add to Google Calendar**, so the phone reminds you before a ride.
- **Pay by UPI** after the drop-off, with the driver and amount filled in. The rider still checks and pays in their own UPI app.
- **Work email badge.** Members who joined with an office email can show the company's domain next to their name.
- The place boxes list your last 5 places first. Offer a ride remembers your vehicle.
- Organisers can read reports in the app, on the page with the weekly count.

### Under the hood
- `firestore.rules` has new parts for `needs`, `mytrips` and `badges`, and lets organisers read reports.
- GitHub runs the database rules tests on every push and pull request.

## 29 December 2026, 7:30 pm

### Changed
- Find a ride no longer shows a second Offer a ride button when there are no rides. It says if other days have rides, and offers only I need a ride now.

## 29 December 2026, 7 pm

### Fixed
- Offer a ride: the map draws the road from your own start to your own end when riders will see them. It used to draw a straight line between the listed places closest to them. If you untick "Show riders", the road starts from the listed place, because that is what riders see.
- Both pins stay in view on that map, below the buttons.

## 29 December 2026, later that evening

### Changed
- Find a ride, Now: in All Hyderabad, drivers leaving now are shown one at a time on the map too, with their road and your walk at each end. Swipe the cards sideways to compare them. This also works while drivers can see that you need a ride.

### Fixed
- When you ask the driver to come to your pin, the ride card names your place, not the listed place near it. So does My rides once you have the seat.
- Ticking "Ask the driver to come to my pin" changes the map at once.
- The map always shows both your pickup and your drop. After quick taps or swipes it could stay on the wrong spot.

## 29 December 2026, evening

### Added
- On All Hyderabad, once both places are chosen, the map shows the ride you are looking at: the driver's road, your pickup and drop, and the walk at each end. Swipe the cards sideways to compare rides. Tap a walk to zoom in on it.
- My rides says how soon the driver reaches your pickup while they share their live location.

### Changed
- After choosing both places, the search folds into one line so that the map, the ride and the Request seat button fit on one screen. Tap Change to open it again.
- Home has two buttons instead of three: Find a ride and Offer a ride. Each then asks when: Now, or a day. Plan ahead and Ride now are no longer separate buttons, and nothing they did is gone.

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
