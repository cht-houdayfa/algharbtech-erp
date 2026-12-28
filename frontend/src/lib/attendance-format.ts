/** 95 -> "1:35" (hours and minutes); "" for nothing. */
export function duration(minutes: number) {
  return minutes > 0 ? `${Math.floor(minutes / 60)}:${String(Math.round(minutes % 60)).padStart(2, "0")}` : "";
}

/** 8.5 -> "08:30", for a time input. */
export function hourToTime(hour: number) {
  const total = Math.round(hour * 60);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** "08:30" -> 8.5; NaN when not a time. */
export function timeToHour(time: string) {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time);
  return match ? Number(match[1]) + Number(match[2]) / 60 : NaN;
}
