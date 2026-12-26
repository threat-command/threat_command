#!/usr/bin/env bash
# Installs, removes or checks the GPU recorder on aeryn (docs/qa/aeryn-recorder.md). Run from hoth; idempotent.
#   scripts/qa/aeryn-recorder/install.sh [install|uninstall|status] [--host aeryn] [--purge]
# install: copies recorder.mjs to ~/Library/Application Support/gen-recorder/ and loads the user launchd agent com.dev.gen-gpu-recorder (KeepAlive, low priority).
# uninstall: unloads and removes the agent and the script; --purge also deletes the record (log/, samples/, crashes/).
set -euo pipefail
cmd=install; host=aeryn; purge=0
while [ $# -gt 0 ]; do
  case "$1" in
    install|uninstall|status) cmd="$1" ;;
    --host) host="$2"; shift ;;
    --purge) purge=1 ;;
    *) echo "unknown argument $1" >&2; exit 2 ;;
  esac
  shift
done
here="$(cd "$(dirname "$0")" && pwd)"
label=com.dev.gen-gpu-recorder
ssh_() { ssh -o BatchMode=yes -o ConnectTimeout=8 "$host" "$@"; }

case "$cmd" in
  install)
    ssh_ 'mkdir -p "$HOME/Library/Application Support/gen-recorder"'
    scp -q -o BatchMode=yes "$here/recorder.mjs" "$host:Library/Application Support/gen-recorder/recorder.mjs.new"
    ssh_ 'bash -s' <<'REMOTE'
set -euo pipefail
root="$HOME/Library/Application Support/gen-recorder"
plist="$HOME/Library/LaunchAgents/com.dev.gen-gpu-recorder.plist"
node="$(command -v node || true)"; [ -x "$node" ] || node=/opt/homebrew/bin/node
[ -x "$node" ] || { echo "no node on this machine" >&2; exit 1; }
mv -f "$root/recorder.mjs.new" "$root/recorder.mjs"
cat > "$plist.new" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.dev.gen-gpu-recorder</string>
  <key>ProgramArguments</key><array><string>$node</string><string>$root/recorder.mjs</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>ProcessType</key><string>Background</string>
  <key>Nice</key><integer>10</integer>
  <key>LowPriorityIO</key><true/>
  <key>StandardOutPath</key><string>$root/recorder.out</string>
  <key>StandardErrorPath</key><string>$root/recorder.err</string>
</dict></plist>
PLIST
mv -f "$plist.new" "$plist"
uid="$(id -u)"
launchctl bootout "gui/$uid/com.dev.gen-gpu-recorder" 2>/dev/null || true
# bootout returns before the job is gone; a bootstrap straight after it fails with an I/O error
for _ in 1 2 3 4 5 6 7 8 9 10; do launchctl print "gui/$uid/com.dev.gen-gpu-recorder" >/dev/null 2>&1 || break; sleep 1; done
launchctl bootstrap "gui/$uid" "$plist" || { sleep 2; launchctl bootstrap "gui/$uid" "$plist"; }
launchctl kickstart "gui/$uid/com.dev.gen-gpu-recorder" 2>/dev/null || true
echo "installed: $root/recorder.mjs, $plist"
REMOTE
    "$0" status --host "$host"
    ;;
  uninstall)
    ssh_ "purge=$purge bash -s" <<'REMOTE'
uid="$(id -u)"
root="$HOME/Library/Application Support/gen-recorder"
launchctl bootout "gui/$uid/com.dev.gen-gpu-recorder" 2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/com.dev.gen-gpu-recorder.plist" "$root/recorder.mjs" "$root/recorder.mjs.new"
if [ "$purge" = 1 ]; then rm -rf "$root"; echo "removed the agent and the record"; else echo "removed the agent; the record stays in $root"; fi
REMOTE
    ;;
  status)
    ssh_ 'bash -s' <<'REMOTE'
uid="$(id -u)"
root="$HOME/Library/Application Support/gen-recorder"
launchctl print "gui/$uid/com.dev.gen-gpu-recorder" 2>/dev/null | grep -E "^\s*(state|pid|runs|last exit code) " || echo "not loaded"
[ -f "$root/recorder.mjs" ] && /opt/homebrew/bin/node "$root/recorder.mjs" --status || true
pid="$(launchctl print "gui/$uid/com.dev.gen-gpu-recorder" 2>/dev/null | awk '/^\s*pid = /{print $3}')"
[ -n "${pid:-}" ] && ps -o pid,pcpu,rss,etime,command -p "$pid" || true
REMOTE
    ;;
esac
