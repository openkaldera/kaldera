#!/usr/bin/env bash
# Build the ash fall model Tephra2 (forward model only) from pinned sources into bin/tephra2 (or $1). It is GPL-3 and runs
# as a separate program. Needs curl and a C compiler. Running it again with the same pin does nothing. Offline, set
# TEPHRA2_MIRROR to a base URL serving the same archive (tephra2-<commit>.tar.gz); the checksum still applies.
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT=${1:-$(pwd)/bin/tephra2}

COMMIT=ff621c6612afa730d7a21ce9832e80af4fff3964
SHA256=718d2de3aff39cb45226505a5982976d5a81956d8a228d6ef0682e6f31175137
URL=https://github.com/geoscience-community-codes/tephra2/archive/$COMMIT.tar.gz
[[ -z ${TEPHRA2_MIRROR:-} ]] || URL=$TEPHRA2_MIRROR/tephra2-$COMMIT.tar.gz

STAMP="Tephra2 2.0 (${COMMIT:0:7})"
if [[ -x $OUT/tephra2 && -f $OUT/VERSION && "$(cat "$OUT/VERSION")" == "$STAMP" ]]; then
  echo "tephra2 up to date in $OUT"
  exit 0
fi

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
curl -fsSL -o "$WORK/src.tar.gz" "$URL"
if command -v sha256sum >/dev/null; then got=$(sha256sum "$WORK/src.tar.gz" | cut -d' ' -f1); else got=$(shasum -a 256 "$WORK/src.tar.gz" | cut -d' ' -f1); fi
if [[ $got != "$SHA256" ]]; then
  echo "checksum mismatch for $URL: $got" >&2
  exit 1
fi
mkdir -p "$WORK/src" "$WORK/gc" "$OUT/licenses"
tar xzf "$WORK/src.tar.gz" -C "$WORK/src" --strip-components 1

# The sources ask a garbage collector for memory. A run lasts a second, so plain allocation does.
cat >"$WORK/gc/gc.h" <<'EOF'
#include <stdlib.h>
#define GC_MALLOC(n) calloc(1, (n))
#define GC_REALLOC(p, n) realloc((p), (n))
EOF
"${CC:-cc}" -O3 -w -I"$WORK/gc" -o "$OUT/tephra2" "$WORK/src/forward_src/new_tephra.c" "$WORK/src/common_src/tephra2_calc.c" -lm
cp "$WORK/src/license.md" "$OUT/licenses/Tephra2-LICENSE"
{
  echo "Tephra2 at $COMMIT (C. Bonadonna, C. B. Connor, L. J. Connor, T. Hincks), GNU GPL v3:"
  echo "https://github.com/geoscience-community-codes/tephra2"
  echo "Built from unmodified sources, with calloc and realloc in place of the Boehm garbage collector."
} >"$OUT/licenses/NOTICE"
printf '%s\n' "$STAMP" >"$OUT/VERSION"
echo "$STAMP built in $OUT"
