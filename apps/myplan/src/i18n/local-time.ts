// The clock of the person who uses this device, as "2026-12-29T21:05:00.000". Never the clock of one country.
export function localTime(ms: number) {
  return new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, -1);
}
