export const WEEKDAYS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 7, label: "Sun" },
];

// Matches the backend default; Sunday must be selected explicitly
export const DEFAULT_LOGIN_DAYS = [1, 2, 3, 4, 5, 6];

export function istToday() {
  return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
}

export function loadLoginDays(value) {
  return Array.isArray(value) && value.length ? value.map(Number) : [...DEFAULT_LOGIN_DAYS];
}

/** Store the default Monday–Saturday selection as null. */
export function serializeLoginDays(selected) {
  const days = [...new Set(selected.map(Number))].sort((a, b) => a - b);
  return days.join() === DEFAULT_LOGIN_DAYS.join() ? null : days;
}

export function loadLoginExceptions(value) {
  const today = istToday();
  return (Array.isArray(value) ? value : [])
    .filter((slot) => slot?.date >= today)
    .map(({ date, startTime, endTime }) => ({ date, startTime, endTime }));
}

export function serializeLoginExceptions(slots) {
  return slots.length
    ? slots.map(({ date, startTime, endTime }) => ({ date, startTime, endTime }))
    : null;
}

export function validateLoginSchedule(days, slots = []) {
  if (!days.length) return "Select at least one login day.";
  for (const slot of slots) {
    if (!slot.date || !slot.startTime || !slot.endTime) {
      return "Fill in the date, start time and end time for each extra login slot.";
    }
    if (slot.endTime <= slot.startTime) {
      return "Extra login slot end time must be after its start time.";
    }
  }
  return "";
}

export function formatLoginDays(value) {
  const days = loadLoginDays(value).sort((a, b) => a - b);
  if (days.length === 7) return "Every day";
  const contiguous = days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  const label = (d) => WEEKDAYS[d - 1]?.label ?? "";
  if (contiguous && days.length > 2) return `${label(days[0])} – ${label(days[days.length - 1])}`;
  return days.map(label).join(", ");
}

export function formatLoginException(slot) {
  const [y, m, d] = slot.date.split("-");
  return `${d}-${m}-${y} ${slot.startTime} – ${slot.endTime}`;
}

export function canManageLoginSchedule(currentUser, targetId = null) {
  const role = currentUser?.role;
  if (role === "master") return true;
  if (role !== "admin" && role !== "manager") return false;
  return targetId == null || Number(targetId) !== Number(currentUser.id);
}
