// It installs the loader for the split files of the Web app, so it stands before the first language.
import "expo";
// The OS can start a closed app only to run this task. Define it before the routes.
import "@/platform/update-push";
import { ready } from "@/i18n";

const start = () => require("expo-router/entry");
if (ready) void ready.then(start);
else start();
