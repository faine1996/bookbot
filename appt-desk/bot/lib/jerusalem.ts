const TIME_ZONE = "Asia/Jerusalem";

type JerusalemParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function jerusalemParts(instant: Date): JerusalemParts {
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);

  const read = (type: Intl.DateTimeFormatPartTypes): number => {
    const value = formatted.find((part) => part.type === type)?.value;
    if (!value) {
      throw new Error(`Missing ${type} in Asia/Jerusalem conversion`);
    }
    return Number(value);
  };

  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour"),
    minute: read("minute"),
    second: read("second"),
  };
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function jerusalemLocalToUtc(date: string, time: string): Date {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(time);
  if (!dateMatch || !timeMatch) {
    throw new Error("Use date YYYY-MM-DD and time HH:MM in Asia/Jerusalem.");
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const wanted = Date.UTC(year, month - 1, day, hour, minute, 0);

  let utc = wanted;
  for (let i = 0; i < 4; i += 1) {
    const parts = jerusalemParts(new Date(utc));
    const asUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );
    utc += wanted - asUtc;
  }

  return new Date(utc);
}

export function formatJerusalemRfc3339(instant: Date): string {
  const parts = jerusalemParts(instant);
  const localAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  const offsetMinutes = Math.round((localAsUtc - instant.getTime()) / 60000);
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const offset = `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}${offset}`;
}

export function addMinutes(instant: Date, minutes: number): Date {
  return new Date(instant.getTime() + minutes * 60_000);
}

export function jerusalemDateOf(instant: Date): string {
  const parts = jerusalemParts(instant);
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}

export function addJerusalemDays(date: string, days: number): string {
  const noon = jerusalemLocalToUtc(date, "12:00");
  return jerusalemDateOf(addMinutes(noon, days * 24 * 60));
}

export function weekdayInJerusalem(date: string): number {
  const noon = jerusalemLocalToUtc(date, "12:00");
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    weekday: "short",
  }).format(noon);
  const order = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const index = order.indexOf(weekday);
  if (index < 0) {
    throw new Error(`Could not read weekday for ${date}`);
  }
  return index;
}

export const JERUSALEM_TIME_ZONE = TIME_ZONE;
