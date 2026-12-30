#!/bin/zsh -l
# Builds the add-on, has Mozilla sign it (unlisted) and opens it in Firefox to install.
# Only needed when the extension changes: a signed add-on stays installed.
# The API key (https://addons.mozilla.org/developers/addon/api/key/) is asked for once and
# kept in the macOS Keychain. To enter a new one:
#   security delete-generic-password -s argument-analyzer-amo
cd "$(dirname "$0")/extension" || exit 1
item=argument-analyzer-amo

if ! security find-generic-password -s $item >/dev/null 2>&1; then
  read "issuer?JWT issuer: "
  echo "JWT secret (asked for twice, not shown):"
  security add-generic-password -s $item -a "$issuer" -w || exit 1
fi
export WEB_EXT_API_KEY=$(security find-generic-password -s $item | sed -n 's/.*"acct"<blob>="\(.*\)"/\1/p')
export WEB_EXT_API_SECRET=$(security find-generic-password -s $item -w)

# Mozilla signs each version number once.
version=$(node -p 'require("./package.json").version')
if ls ../signed/*-$version.xpi >/dev/null 2>&1; then
  version=$(node -e '
    const fs = require("fs"), text = fs.readFileSync("package.json", "utf8");
    const [a, b, c] = JSON.parse(text).version.split(".");
    const next = `${a}.${b}.${+c + 1}`;
    fs.writeFileSync("package.json", text.replace(/"version": "[^"]*"/, `"version": "${next}"`));
    console.log(next);')
fi
echo "Signing version $version. Mozilla can take a few minutes."
pnpm build:firefox &&
  pnpm dlx web-ext@10.10.0 sign --channel=unlisted --source-dir=.output/firefox-mv2 --artifacts-dir=../signed &&
  open -a Firefox "$(ls -t ../signed/*.xpi | head -1)"
