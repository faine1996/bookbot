---
cron: "*/15 * * * *"
---

Scan recent Gmail for new appointment messages, including forwarded SMS.
Call `scan_appointment_mail`, then read any message that looks like an appointment.
If the date and time are clear, call `book_appointment`.
If a weekend-before reminder may be needed, do not add it. Record that it still needs a yes.
Skip messages that are not appointments. Do not send mail.
