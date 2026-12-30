# appt-desk

An always-on agent that turns appointments into Google Calendar reminders, in Israel time.

You give it a date and a time, or it finds them in your email. It adds popup reminders you can dismiss or snooze, and it never marks you as busy.

## What you get

For an appointment on Tuesday at 10:00:

| Reminder | When | Added |
| --- | --- | --- |
| Evening before | Monday 20:00 | Always |
| 90 minutes before | Tuesday 08:30 | Always |
| At the start | Tuesday 10:00 | Always |
| Weekend before | Saturday 20:00 | Only after you say yes |

Reminders whose time has already passed are skipped.

## How appointments get in

| Source | How it works | Status |
| --- | --- | --- |
| Email | Every 15 minutes, new mail that is not a promotion goes to the agent | Needs Gmail and Google Calendar connected on the deployment page |
| Chat | Type the appointment in the agent's playground, or speak it with the phone keyboard's microphone | Works once the agent is deployed |
| Phone call | Speak or type into `capture/index.html`, then copy the message into the chat | The page is a local file and is not hosted yet |
| SMS | MacroDroid on Android emails appointment texts to your own Gmail, where the mail scan finds them | Needs [setup on the phone](#set-up-sms-on-android) |

## How it works

```mermaid
flowchart LR
  SMS[Android SMS] -->|MacroDroid| Gmail
  Gmail -->|new mail only| Agent
  Chat[Chat or capture page] --> Agent
  Agent[Language model: finds title, date, time] --> Book[book_appointment: rules in code]
  Book <-->|already booked?| Store[(Key-value store)]
  Book --> Calendar[Google Calendar]
```

The language model reads messy text in Hebrew or English and works out the title, date and time. Ordinary code does everything that must be exact: the reminder times, the duplicate check and the calendar write.

## Technology

| Part | Used for |
| --- | --- |
| TypeScript on Node.js | All agent code |
| [Agent SDK](https://cursor.com/docs/agent-sdk) (`@grok/agent-sdk`) | Agent structure, schedule, webhook, storage and hosting |
| `grok-4.7` | Understanding the messages |
| MCP connections | Access to Gmail and Google Calendar without storing passwords or tokens in this repo |
| Zod | Checking the input to every tool |
| `Intl.DateTimeFormat` | Israel time, including summer and winter clock changes |
| Browser Web Speech API | Speaking into the capture page |
| `node:test` | Booking and mail scan tests against a fake calendar and inbox |

## Decisions

- **Reminders, not busy blocks.** The first version blocked out the time. The owner wanted something to swipe away or snooze, so events are now marked free, with a popup at the event time.
- **A separate event for each reminder.** Each one appears at its own time with its own title, such as "In 90 minutes: Dentist".
- **The model never does the date arithmetic.** Reminder times come from `bot/lib/windows.ts`, so they are the same every time.
- **One way to write to the calendar.** The model is blocked from calling the calendar directly. Only `book_appointment` can write to it.
- **Duplicates are matched by date and start time.** The same email is scanned many times and the model may word the title differently each time. The cost is that two different appointments at the same minute share one set of reminders.
- **Progress is saved after every reminder.** If Google fails halfway, the next try adds only what is missing.
- **No new mail, no model run.** Ordinary code checks the inbox first, so the model is not used when there is nothing to read.
- **SMS travels through Gmail.** Sending texts straight to the agent would put its access token on the phone, and that token opens the whole agent. An email to yourself needs no token.
- **Gmail is read-only.** The agent can search and read mail but cannot send or delete it.

## Known limits

- A hosted agent cannot read the SMS inbox on a phone. The phone has to forward the messages, and chat messages sent over RCS or WhatsApp are not SMS.
- How long a notification stays on screen, and how snooze behaves, is controlled by Android and the Google Calendar app. The agent cannot make a reminder keep snoozing until an hour after the start.
- If an appointment is moved, the agent adds the new time but does not remove the old reminders.
- A mail scan has nobody to ask, so weekend-before reminders have to be requested in the chat.

## Project layout

```text
bot/
  agent.ts               model and allowed built-in tools
  instructions.md        the agent's standing instructions
  skills/                step-by-step booking procedure
  tools/                 book, preview, scan mail, recall memory
  lib/                   Israel time and reminder calculations
  mcp-connections/       Gmail and Google Calendar
  channels/intake.ts     where scans and other messages start a run
  schedules/scan-mail.ts the 15-minute mail scan
capture/index.html       speak-or-type page
tests/                   booking and mail scan tests
evals/                   a check of the model's behavior
```

## Develop

Requires Node.js 22.13 or newer.

```bash
npm install
npm test
npm run check
npx agent-sdk validate --dir .
npx agent-sdk tool call preview_appointment_windows --dir . --input '{"date":"2027-01-12","time":"10:00"}'
```

## Deploy

The agent runs on managed hosting from a pushed commit, so merging a change does not update the live agent. It has to be deployed again.

After the first deployment, open the [deployment page](https://cursor.com/dashboard/deployed-agents/appt-desk) and connect Gmail and Google Calendar.

## Set up SMS on Android

[MacroDroid](https://play.google.com/store/apps/details?id=com.arlosoft.macrodroid) is free for up to five macros and shows ads inside the app. This needs one macro.

1. Install MacroDroid from Google Play, open it and tap **Add Macro**.
2. Under **Triggers**, add **SMS Received**, then **Any Number**, then **Contains**. Turn on **Enable Regex** and paste:

   ```text
   (?i)(תור|פגישה|ביקור|appointment)
   ```

3. Under **Actions**, add **Send Email**, then **Gmail Account**, and choose your account.
   - Email address: your own Gmail address
   - Subject: `SMS appointment from {sms_number}`
   - Message text: `{sms_message}`
4. Save the macro and allow the SMS permission.
5. In MacroDroid's settings, turn on **Ignore Battery Optimisations** so Android does not stop it.

Only texts containing one of those words leave the phone. Bank codes and private messages do not match unless they contain one of the words. Add your clinic's wording to the list if a text is missed.
