#!/usr/bin/env bash
# Which backup sets are kept: 3 newest, then the newest of each of 7 days, 4 weeks and 6 months.
#   bash deploy/demo/backup/test_retention.sh
set -euo pipefail
cd "$(dirname "$0")"
failed=0
expect() {  # expect <what> <expected> <actual>
  if [[ "$2" == "$3" ]]; then echo "ok   $1"; else echo "FAIL $1: expected [$2], got [$3]"; failed=1; fi
}
kept() { bash backup.sh keep | sort -r; }

# One backup a night for 400 nights, the last one on Thursday 2026-12-24.
nights=$(for i in $(seq 0 399); do date -u -d "2026-12-24 01:30 UTC $i days ago" +%Y%m%dT%H%M%SZ-nightly; done)
expect "400 nights: 7 days, 4 weeks, 6 months" \
  "20261224 20261223 20261222 20261221 20261220 20261219 20261218 20261213 20261206 20261130 20261031 20260930 20260831 20260731" \
  "$(kept <<<"$nights" | cut -c1-8 | xargs)"
expect "input order does not matter" "$(kept <<<"$nights")" "$(sort <<<"$nights" | kept)"

# Several updates the same day: the 3 newest stay, then the newest of the other days.
expect "same day" "20261224T120000Z-update 20261224T110000Z-update 20261224T100000Z-update 20261223T013000Z-nightly" \
  "$(printf '%s\n' 20261224T{08,09,10,11,12}0000Z-update 20261223T013000Z-nightly | kept | xargs)"

# After a long stop the old sets are not thrown away: they count by what exists, not by today's date.
expect "old sets only" "20250102T013000Z-nightly 20250101T013000Z-nightly" \
  "$(printf '%s\n' 20250101T013000Z-nightly 20250102T013000Z-nightly | kept | xargs)"

expect "anything else in the folder is ignored" "20261224T013000Z-nightly" \
  "$(printf '%s\n' 20261224T013000Z-nightly .partial-20261224T020000Z-nightly notes.txt | kept | xargs)"
expect "nothing" "" "$(printf '' | kept)"
exit "$failed"
