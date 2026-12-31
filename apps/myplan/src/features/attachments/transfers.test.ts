import { keep, release, restoreFile, type Source } from "@/platform/files";
import { entries, read } from "@/platform/offline";
import { type Destination, Transfers } from "./transfers";

jest.mock("expo-crypto", () => ({ randomUUID: () => "upload-1" }));
jest.mock("@/features/auth/session", () => ({}));
jest.mock("@/services/api/client", () => ({}));
jest.mock("@/services/sync/connection", () => ({}));
jest.mock("@/platform/recovery", () => ({ own: async () => () => {} }));
jest.mock("@/platform/files", () => ({ keep: jest.fn(), release: jest.fn(), restoreFile: jest.fn() }));
jest.mock("@/platform/offline", () => ({
  entries: jest.fn(),
  read: jest.fn(),
  put: jest.fn(),
  remove: jest.fn().mockResolvedValue(undefined),
}));

const target: Destination = {
  tab: "rundowns",
  doc: "plan",
  item: "talk",
  useFor: { category: "PPT", epoch: "1" },
};
const file = { name: "slides.pdf", bytes: 200 } as Source;
const queue = () => new Transfers("account", "booth", "scope");

it.each(["new", "replacement"])("cancelling a %s copy leaves no file behind", async (kind) => {
  const uploads = queue();
  const stored = new Set<string>();
  jest.mocked(release).mockImplementation(async (key) => {
    stored.delete(key);
  });
  if (kind === "replacement") {
    jest.mocked(keep).mockResolvedValueOnce(file);
    await uploads.add(target, [file]);
  }
  let copied!: () => void;
  const copying = new Promise<void>((resolve) => {
    jest.mocked(keep).mockImplementationOnce(async (key) => {
      await new Promise<void>((done) => {
        copied = done;
        resolve();
      });
      stored.add(key);
      return file;
    });
  });
  const adding = kind === "new" ? uploads.add(target, [file]) : uploads.resume(uploads.jobs[0], file);
  await copying;
  const cancelled = uploads.cancel(uploads.jobs[0]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  copied();
  await Promise.all([adding, cancelled]);
  expect(uploads.jobs).toHaveLength(0);
  expect(stored.size).toBe(0);
});

it("does not upload a partial local copy after an interrupted save", async () => {
  const first = queue();
  jest.mocked(keep).mockResolvedValueOnce(file);
  await first.add(target, [file]);
  const [job] = first.jobs;
  first.stop();
  jest.mocked(entries).mockResolvedValue([["scope:upload:upload1", job]]);
  jest.mocked(read).mockResolvedValue(job);
  jest.mocked(restoreFile).mockResolvedValue({ ...file, bytes: 19 });
  const resumed = queue();
  await resumed.start();
  expect(resumed.jobs).toHaveLength(1);
  expect(resumed.files.get(job.upload)?.source).toBeUndefined();
  resumed.stop();
});
