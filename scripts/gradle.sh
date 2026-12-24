#!/usr/bin/env bash
# Runs Gradle in android/. When a library server turns the download away (too many requests, a time-out), it waits and tries again;
# any other failure ends at once.
set -uo pipefail
cd "$(dirname "$0")/../android" && chmod +x gradlew
log=$(mktemp)
for wait in 60 120 240 0; do
  ./gradlew "$@" 2>&1 | tee "$log" && exit 0
  grep -qE "Could not (GET|HEAD|resolve|download)|Read timed out|Connection reset" "$log" || exit 1
  [ "$wait" = 0 ] && exit 1
  echo "::warning::A library server did not answer. Trying again in $wait seconds."
  sleep "$wait"
done
