#!/bin/zsh -l
# Has Mozilla sign the add-on (unlisted), so Firefox keeps it installed after a restart.
# Needs an API key from https://addons.mozilla.org/developers/addon/api/key/
# Mozilla signs each version number once: raise "version" in extension/package.json first
# when signing again.
cd "$(dirname "$0")/extension" || exit 1
read "WEB_EXT_API_KEY?JWT issuer: "
read -s "WEB_EXT_API_SECRET?JWT secret (not shown): "; echo
export WEB_EXT_API_KEY WEB_EXT_API_SECRET
pnpm build:firefox &&
  pnpm dlx web-ext@10.10.0 sign --channel=unlisted --source-dir=.output/firefox-mv2 --artifacts-dir=../signed &&
  open -a Firefox "$(ls -t ../signed/*.xpi | head -1)"
