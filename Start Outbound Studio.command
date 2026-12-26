#!/bin/zsh
set -eu
cd "${0:A:h}"
export NEXT_TELEMETRY_DISABLED=1
base='http://127.0.0.1:4196'
ready() {
  /usr/bin/curl --silent --fail --max-time 2 "$base/" | /usr/bin/grep -q 'Outbound Studio · Workflows'
}
if ready; then
  /usr/bin/open "$base/?example=1"
  exit 0
fi
if /usr/sbin/lsof -nP -iTCP:4196 -sTCP:LISTEN >/dev/null; then
  print 'Port 4196 is in use by another process. No changes made.'
  exit 1
fi
if [[ ! -x node_modules/.bin/next || ! -f .next/BUILD_ID ]]; then
  print 'The production build is missing. Follow the clean setup in README.md.'
  exit 1
fi
(
  for attempt in {1..35}; do
    if ready; then
      /usr/bin/open "$base/?example=1"
      exit
    fi
    sleep 1
  done
) &
exec npm start
