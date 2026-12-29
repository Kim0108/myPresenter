import { today } from "@/features/rundowns/model";
import { localTime } from "./local-time";

// Run in more than one zone: TZ=America/New_York, TZ=Asia/Jakarta
test("times and dates follow the clock of the device", () => {
  const at = new Date(2026, 11, 29, 23, 5, 9);
  expect(localTime(at.getTime())).toBe("2026-12-29T23:05:09.000");
  const now = new Date();
  expect(today().split("-").map(Number)).toEqual([now.getFullYear(), now.getMonth() + 1, now.getDate()]);
});
