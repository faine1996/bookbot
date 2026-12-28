import {
  addJerusalemDays,
  addMinutes,
  formatJerusalemRfc3339,
  jerusalemLocalToUtc,
  weekdayInJerusalem,
} from "./jerusalem.js";

export type AppointmentWindowInput = {
  date: string;
  time: string;
  durationMinutes?: number;
};

export type TimedWindow = {
  start: string;
  end: string;
};

export type AppointmentWindows = {
  timeZone: "Asia/Jerusalem";
  appointmentStart: string;
  before: TimedWindow;
  appointment: TimedWindow;
  afterStart: TimedWindow;
  eveningBefore: TimedWindow;
  weekendBefore: TimedWindow;
};

function weekendSaturdayBefore(date: string): string {
  const weekday = weekdayInJerusalem(date);
  const daysBack = weekday === 6 ? 7 : weekday + 1;
  return addJerusalemDays(date, -daysBack);
}

function reminderWindow(start: Date): TimedWindow {
  return {
    start: formatJerusalemRfc3339(start),
    end: formatJerusalemRfc3339(addMinutes(start, 15)),
  };
}

export function planAppointmentWindows(
  input: AppointmentWindowInput,
): AppointmentWindows {
  const start = jerusalemLocalToUtc(input.date, input.time);
  const eveningDate = addJerusalemDays(input.date, -1);
  const weekendDate = weekendSaturdayBefore(input.date);

  return {
    timeZone: "Asia/Jerusalem",
    appointmentStart: formatJerusalemRfc3339(start),
    before: reminderWindow(addMinutes(start, -90)),
    appointment: reminderWindow(start),
    afterStart: reminderWindow(addMinutes(start, 60)),
    eveningBefore: reminderWindow(jerusalemLocalToUtc(eveningDate, "20:00")),
    weekendBefore: reminderWindow(jerusalemLocalToUtc(weekendDate, "20:00")),
  };
}
