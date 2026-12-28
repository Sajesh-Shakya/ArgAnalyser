# Discussion-thread argument analyzer

A Chrome side panel that shows how the debate in a Hacker News thread stands: a
verdict on one claim, a graph of which comments support or attack what, and
controls to contest it. It describes the debate, not whether the claim is true.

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

The default model is `claude-opus-5-6`; set `ANALYZER_MODEL=claude-haiku-5-5` to
compare. Opus requests also allow a server-side fallback model if one is declined.
Replies are cached in `server/.cache`, so re-analyzing a thread costs nothing.

On macOS you can double-click `start-server.command` to start the server, or run
`scripts/login-server.sh install` once to have it run from login (`remove` undoes
it; log in `~/Library/Logs/argument-analyzer.log`). After changing server code,
restart it with `launchctl kickstart -k gui/$(id -u)/local.argument-analyzer`.

To keep the add-on installed in Firefox, double-click `sign-firefox.command`. It
needs an API key from <https://addons.mozilla.org/developers/addon/api/key/> and
uploads the add-on to Mozilla to be signed, without listing it publicly.

## Test

    cd extension && pnpm test && pnpm typecheck
    cd server && uv run pytest

## Status

| Milestone | State |
|---|---|
| M1 solver | Done |
| M2 extraction | Done. Real `claude-opus-5-6` replies are recorded for the three saved threads |
| M3 Hacker News extension | Done. Checked on three live threads with `claude-opus-5-6` |
| M4 graph and contesting | Done |
| M5 check against people | Blank sheets in `eval/labels/`; needs hand labels |
| M6 onwards | Not started |

After changing a prompt, record real replies again (this calls the API) and commit them:

    cd server && uv run python ../eval/scripts/record_replies.py && uv run pytest
