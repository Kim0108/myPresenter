import { entries, put, read } from "@/platform/offline";
import { own } from "@/platform/recovery";
import type { PlanDoc } from "@/services/api/routes";
import scenario from "../../../tests/service.json";
import { DraftQueue, documentKey } from "./drafts";

jest.mock("expo-crypto", () => ({ randomUUID: () => "visit-1" }));
jest.mock("@/features/auth/session", () => ({}));
jest.mock("@/services/api/client", () => ({ retryDeadline: () => undefined }));
jest.mock("./connection", () => ({}));
jest.mock("@/platform/offline", () => ({ entries: jest.fn(), put: jest.fn(), read: jest.fn() }));
jest.mock("@/platform/recovery", () => ({
  legacy: () => [],
  own: jest.fn(),
  previousTab: () => null,
  markTab: jest.fn(),
  protectUnsaved: () => jest.fn(),
}));

it("keeps the final offline edit when the planner switches booths before storage answers", async () => {
  const base = scenario.rundown as PlanDoc;
  const queue = () => new DraftQueue("person", "booth", "scope");
  const release = jest.fn();
  jest.mocked(own).mockResolvedValue(release);
  jest.mocked(entries).mockResolvedValue([]);
  const first = queue();
  await first.start();
  for (const name of ["First", "Last"]) {
    first.edit({ tab: "rundowns", epoch: "1", base, draft: { ...base, name } });
  }
  await first.stop();
  const write = jest.mocked(put).mock.calls.at(-1);
  expect(write).toBeDefined();
  if (!write) return;
  expect(release).toHaveBeenCalledTimes(1);
  const [, key, value] = write;
  jest.mocked(entries).mockResolvedValue([[key, value]]);
  jest.mocked(read).mockResolvedValue(value);
  const reopened = queue();
  await reopened.start();
  const job = reopened.jobs.get(documentKey("rundowns", base.id));
  expect(job?.record.draft.name).toBe("Last");
  await reopened.stop();
});
