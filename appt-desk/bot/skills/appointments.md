---
description: Use when booking, scanning, or confirming an appointment from email, SMS, a call note, or a typed date and time.
---

# Appointment booking

1. Get a date and a start time in Asia/Jerusalem. If either is missing, ask.
2. Call `preview_appointment_windows` and restate the reminder times.
3. Call `book_appointment` only when the date and time are clear.
4. Always create the free popup reminders: 90 minutes before, at the start, and the evening before. Do not add a separate reminder one hour after the start.
5. Ask before a weekend-before reminder. Call `book_appointment` with `includeWeekendBefore: true` only after a yes.
6. Treat Hebrew and English notices as appointments when they name a visit, תור, בדיקה, or clinic time.
7. If `book_appointment` returns `alreadyBooked`, say so and stop. If the existing title is clearly a different appointment at the same time, tell the person about the clash.
8. Name any reminder in `skippedPast` as not added because its time has passed.
