#!/bin/zsh
# macOS: run the analysis server in the background from login on.
#   scripts/login-server.sh install | remove
label=local.argument-analyzer
plist=$HOME/Library/LaunchAgents/$label.plist
log=$HOME/Library/Logs/argument-analyzer.log
server=${0:A:h:h}/server

launchctl bootout gui/$UID/$label 2>/dev/null
case $1 in
  remove) rm -f $plist; echo "Removed." ;;
  install)
    cat > $plist <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key>
  <array><string>$(command -v uv)</string><string>run</string><string>python</string><string>app.py</string></array>
  <key>WorkingDirectory</key><string>$server</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>60</integer>
  <key>StandardOutPath</key><string>$log</string>
  <key>StandardErrorPath</key><string>$log</string>
</dict></plist>
PLIST
    launchctl bootstrap gui/$UID $plist && echo "Installed. Log: $log" ;;
  *) echo "usage: $0 install | remove"; exit 1 ;;
esac
