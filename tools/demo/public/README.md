# The public demo booth

<https://mypresenter.app/try/> opens the real operator app with a real engine behind it. Each visitor gets a booth of their own with a sample service, without an account. Nothing a visitor does reaches another visitor, and nothing stays.

## Always the released app

- The page and its files are the ones of the live Web app. Its `build-info.json` names the commit, and the demo starts the engine of that commit from `releases/<commit>`.
- `release.sh CHECKOUT` prepares that folder and opens one trial booth. Run it after the checks of a release and before its Web app goes live. Without the folder the demo says that it is being updated, and never shows an older engine.

## Settings can be read, not changed

A real booth refuses its settings to a browser, because they hold paths, a token and the passcode. The demo core runs with `MYPRESENTER_DEMO=1` (`box.sh`), and then answers what Settings asks. Settings shows its pages with a note above them, and refuses every change. The language is the choice of the visitor and works everywhere: it stays in the browser, and the messages of `demo.js` follow it.

## Parts

| File | Task |
| --- | --- |
| `front.py`, `mypresenter-demo.service` | Serves the page, gives each visitor a free booth, carries the connection and ends the booth |
| `demo.js` | The messages around the app: welcome, all booths in use, the countdown, the end |
| `box.sh`, `mypresenter-demo-box@.service` | One booth: read-only system, no network, no graphics card, limited memory and processor. Its library is in memory |
| `mypresenter-demo.slice` | The limit for all booths together |
| `Dockerfile` | The small system in which a booth runs |
| `release.sh` | The engine, fonts, spelling and Bibles of one release. Only Bibles in the public domain go in |

## When a booth ends

- After 5 minutes without a click, key, scroll or movement. The last minute counts down and offers to keep the booth open.
- 90 seconds after the page was closed.
- One address can use three booths at a time.

`https://mypresenter.app/try/status` tells the version, the commit and how many booths are in use.
