# Discussion-thread argument analyzer

A Chrome side panel that shows how the debate in a Hacker News thread stands: a
verdict on one claim, a map of the general arguments on each side with the comments
behind them, and controls to contest it. It describes the debate, not whether the claim is true.

## Run it

Needs Python 3.12+ with [uv](https://docs.astral.sh/uv/), Node 22+ with pnpm, and
Claude API credentials.

    # 1. Server (listens on 127.0.0.1:8765 only)
    cd server
    ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
    uv run python app.py

    # 2. Extension
    cd extension
    pnpm install
    pnpm build

In Chrome, open `chrome://extensions`, turn on Developer mode, choose "Load
unpacked" and select `extension/.output/chrome-mv3`. Open a Hacker News comment
page, click the extension's icon, then press Analyze.

In Firefox, run `pnpm build:firefox`, open `about:debugging`, choose "This
Firefox", then "Load Temporary Add-on" and select
`extension/.output/firefox-mv2/manifest.json`. The panel is a sidebar there.
Firefox drops temporary add-ons when it quits, so load it again next time. The
server remembers the first Firefox add-on that connects and refuses any other.

Settings go in `server/.env`, which git ignores. `ANALYZER_MODEL=asi1` with
`ASI_ONE_API_KEY=...` uses Fetch.ai; without them the server uses `claude-opus-5-6`.
`ANALYZER_EFFORT` (`low`, `medium`, `high`) trades speed for accuracy. Agreement with
the model-made labels in `eval/labels/model`, 163 comments: Opus 85% (with an earlier
prompt), `asi1` medium 74%, `asi1` low (the default for Fetch.ai) 65-72% from run to
run, `asi1-mini` 58%.
### Caching

Finished analyses are kept in `server/.cache`, so re-analyzing an unchanged thread costs
nothing. When a thread has new replies, only those are judged again (the arguments are
then regrouped), and the proposed claim is kept until the thread has about doubled. The
extension keeps your last 20 results, with your changes, in the browser.

The server can also keep a shared copy in Firestore, for another machine or a fresh
clone. It turns this on when `server/firebase-key.json` exists: a service account key
from the Firebase console (Project settings, Service accounts, Generate new private
key), which git ignores. Only public comment text and the model's answers go there.
`firestore.rules` refuses every other client. If Firestore fails, analysis carries on
with the local files.

On macOS you can double-click `start-server.command` to start the server, or run
`scripts/login-server.sh install` once to have it run from login (`remove` undoes
it; log in `~/Library/Logs/argument-analyzer.log`). After changing server code,
restart it with `launchctl kickstart -k gui/$(id -u)/local.argument-analyzer`.

To install or update the add-on in Firefox for good, double-click
`sign-firefox.command`. It has Mozilla sign the add-on, unlisted. It is only needed
when the extension changes. It asks once for an API key from
<https://addons.mozilla.org/developers/addon/api/key/> and keeps it in the Keychain.

## Test

    cd extension && pnpm test && pnpm typecheck
    cd server && uv run pytest

## Status

| Milestone | State |
|---|---|
| M1 solver | Done |
| M2 extraction | Done. Real `asi1` replies are recorded for the three saved threads |
| M3 Hacker News extension | Done. Checked on three live threads with `claude-opus-5-6` |
| M4 graph and contesting | Done. The graph is drawn as a map of general arguments |
| M5 check against people | Blank sheets in `eval/labels/`; needs hand labels |
| M6 onwards | Not started |

After changing a prompt, record real replies again (this calls the API) and commit them:

    cd server && uv run python ../eval/scripts/record_replies.py && uv run pytest
