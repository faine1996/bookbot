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
  busyBlock: TimedWindow;
  eveningBefore: TimedWindow;
  weekendBefore: TimedWindow;
};

function weekendSaturdayBefore(date: string): string {
  const weekday = weekdayInJerusalem(date);
  const daysBack = weekday === 6 ? 7 : weekday + 1;
  return addJerusalemDays(date, -daysBack);
}

export function planAppointmentWindows(
  input: AppointmentWindowInput,
): AppointmentWindows {
  const start = jerusalemLocalToUtc(input.date, input.time);
  const duration = input.durationMinutes && input.durationMinutes > 0
    ? input.durationMinutes
    : 60;
  const busyStart = addMinutes(start, -90);
  const minimumEnd = addMinutes(start, 60);
  const durationEnd = addMinutes(start, duration);
  const busyEnd = durationEnd.getTime() > minimumEnd.getTime()
    ? durationEnd
    : minimumEnd;

  const eveningDate = addJerusalemDays(input.date, -1);
  const eveningStart = jerusalemLocalToUtc(eveningDate, "20:00");
  const eveningEnd = jerusalemLocalToUtc(eveningDate, "20:15");

  const weekendDate = weekendSaturdayBefore(input.date);
  const weekendStart = jerusalemLocalToUtc(weekendDate, "20:00");
  const weekendEnd = jerusalemLocalToUtc(weekendDate, "20:15");

  return {
    timeZone: "Asia/Jerusalem",
    appointmentStart: formatJerusalemRfc3339(start),
    busyBlock: {
      start: formatJerusalemRfc3339(busyStart),
      end: formatJerusalemRfc3339(busyEnd),
    },
    eveningBefore: {
      start: formatJerusalemRfc3339(eveningStart),
      end: formatJerusalemRfc3339(eveningEnd),
    },
    weekendBefore: {
      start: formatJerusalemRfc3339(weekendStart),
      end: formatJerusalemRfc3339(weekendEnd),
    },
  };
}
