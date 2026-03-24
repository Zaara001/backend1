// ─────────────────────────────────────────────────────────────
// COMPANY HOLIDAYS — hardcoded, not editable via UI
// Format: "YYYY-MM-DD": "Holiday Name"
// ─────────────────────────────────────────────────────────────

export const HOLIDAYS: Record<string, string> = {
  "2026-03-19": "Yugadi",
  "2026-04-14": "Sri Ramanavami / Ambedkar Jayanthi",
  "2026-05-01": "May Day / Labour Day",
  "2026-08-26": "Ganesh Chaturthi",
  "2026-10-02": "Gandhi Jayanthi",
  "2026-10-20": "Mahanavami / Ayudha Pooja",
  "2026-10-21": "Vijayadashami",
  "2026-12-25": "Christmas",
};

// Returns true if the given date string (YYYY-MM-DD) is a holiday
export const isHoliday = (dateStr: string): boolean => {
  return dateStr in HOLIDAYS;
};

// Returns the holiday name if it exists, otherwise null
export const getHolidayName = (dateStr: string): string | null => {
  return HOLIDAYS[dateStr] ?? null;
};

// Returns true if the given date string (YYYY-MM-DD) is Saturday or Sunday in IST
export const isWeekend = (dateStr: string): boolean => {
  // Parse the date string directly — no timezone shift needed since dateStr is already IST date
  const [year, month, day] = dateStr.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayOfWeek = date.getUTCDay();
  return dayOfWeek === 0 || dayOfWeek === 6;
};

// Returns true if date is a holiday OR weekend
export const isNonWorkingDay = (dateStr: string): boolean => {
  return isHoliday(dateStr) || isWeekend(dateStr);
};

// Returns the reason for non-working day or null if it's a working day
export const getNonWorkingReason = (
  dateStr: string,
): { type: "HOLIDAY" | "WEEKEND"; name: string } | null => {
  if (isHoliday(dateStr)) {
    return { type: "HOLIDAY", name: HOLIDAYS[dateStr] };
  }
  if (isWeekend(dateStr)) {
    const [year, month, day] = dateStr.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    const dayOfWeek = date.getUTCDay();
    return { type: "WEEKEND", name: dayOfWeek === 0 ? "Sunday" : "Saturday" };
  }
  return null;
};
