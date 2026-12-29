import { t } from "@/i18n";
import { localTime } from "@/i18n/local-time";
import type { Attachment } from "@/services/api/routes";
import { dateLabel, today } from "../rundowns/model";
import type { Step } from "./transfers";

const stages = {
  preparing: "Preparing upload",
  ready: "Waiting to upload",
  sending: "Uploading to myPlan",
  checking: "myPlan is checking the file",
  paused: "Paused",
  waiting: "Waiting to reconnect",
  error: "Upload stopped",
  cancel: "Canceling upload",
  missing: "Choose the original file to continue.",
} as const;
export function transferLabel(step: Step) {
  return t(stages[step]);
}
export function receiptLabel(file: Attachment, online = false) {
  if (file.arrived)
    return t(file.id === file.version ? "Booth received the file" : "Booth received this version");
  return t(
    file.downloadFailed
      ? "Saved in myPlan · Booth download failed"
      : online
        ? "Transferring files to the booth"
        : "Saved in myPlan · Waiting for the booth",
  );
}
export function receiptTime(seconds: number) {
  const date = localTime(seconds * 1000);
  const stamp = date.slice(11, 16);
  return date.slice(0, 10) === today() ? stamp : `${dateLabel(date.slice(0, 10))} · ${stamp}`;
}
