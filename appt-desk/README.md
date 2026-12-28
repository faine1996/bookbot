# appt-desk

Always-on appointment desk for one Google Calendar in Asia/Jerusalem.

## What it does

- Reads recent Gmail for appointment mail, including SMS forwarded into Gmail.
- Accepts a typed or spoken appointment through the playground, the capture page, or the intake webhook.
- Writes free calendar reminders with a popup at 90 minutes before the start, at the start, 60 minutes after the start, and at 20:00 Asia/Jerusalem the day before.
- Leaves those times free, so they do not mark the calendar as busy.
- Asks before adding a weekend-before reminder.

A hosted agent cannot read an Android SMS inbox. On the phone, use an automation app such as MacroDroid: when an SMS arrives, POST the text to the intake webhook after deploy.

## Capture page

Open `capture/index.html` in Chrome on Android. Speak or type, then copy the message into the agent chat.

## Local checks

```bash
npx --yes "@grok/agent-sdk@0.8.7" validate --dir .
npx --yes "@grok/agent-sdk@0.8.7" tool call preview_appointment_windows --dir . --input '{"date":"2027-01-12","time":"10:00"}'
```
