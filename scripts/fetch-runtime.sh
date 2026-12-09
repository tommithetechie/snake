#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EMULATORS_DIR="$ROOT_DIR/vendor/emulators"
GWBASIC_DIR="$ROOT_DIR/vendor/gwbasic"

EMULATORS_VERSION="8.5.3"
EMULATORS_URL="https://registry.npmjs.org/emulators/-/emulators-${EMULATORS_VERSION}.tgz"

GWBASIC_TAG="20261005"
GWBASIC_ZIP_URL="https://codeberg.org/tkchia/GW-BASIC/releases/download/${GWBASIC_TAG}/GWB26A05.ZIP"
GWBASIC_LICENSE_URL="https://codeberg.org/tkchia/GW-BASIC/raw/branch/master/LICENSE"

TMP_DIR="$(mktemp -d)"
cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

mkdir -p "$EMULATORS_DIR" "$GWBASIC_DIR"

echo "Fetching emulators@${EMULATORS_VERSION}..."
curl -fsSL "$EMULATORS_URL" -o "$TMP_DIR/emulators.tgz"
tar -xzf "$TMP_DIR/emulators.tgz" -C "$TMP_DIR" \
  package/LICENSE \
  package/dist/emulators.js \
  package/dist/wdosbox.js \
  package/dist/wdosbox.wasm

cp "$TMP_DIR/package/LICENSE" "$EMULATORS_DIR/LICENSE"
cp "$TMP_DIR/package/dist/emulators.js" "$EMULATORS_DIR/emulators.js"
cp "$TMP_DIR/package/dist/wdosbox.js" "$EMULATORS_DIR/wdosbox.js"
cp "$TMP_DIR/package/dist/wdosbox.wasm" "$EMULATORS_DIR/wdosbox.wasm"

echo "Fetching tkchia/GW-BASIC (${GWBASIC_TAG})..."
curl -fsSL "$GWBASIC_ZIP_URL" -o "$TMP_DIR/GWB26A05.ZIP"
curl -fsSL "$GWBASIC_LICENSE_URL" -o "$GWBASIC_DIR/LICENSE"

python3 - "$TMP_DIR/GWB26A05.ZIP" "$GWBASIC_DIR/GWBASICA.EXE" <<'PY'
import hashlib, sys, zipfile

zip_path, out_path = sys.argv[1], sys.argv[2]
expected_upstream_sha256 = "1a7b92b1aaf893e7f040190b8fa728e3c5b4dd82caaded8fefd0a471f669f7f7"

with zipfile.ZipFile(zip_path, "r") as zf:
    data = bytearray(zf.read("DEVEL/GWBASIC/GWBASICA.EXE"))

actual_sha256 = hashlib.sha256(data).hexdigest()
if actual_sha256 != expected_upstream_sha256:
    raise SystemExit(
        f"Unexpected upstream GWBASICA.EXE SHA-256: {actual_sha256} != {expected_upstream_sha256}"
    )

# Patch tkchia/GW-BASIC OEM.ASM SCCMAP entries for Up (48H), Left (4BH), Right (4DH),
# and Down (50H) from editor control codes (0x9e, 0x9d, 0x9c, 0x9f) to 0x00 so
# KEYINP falls through to KEYSC2 and INKEY$ emits genuine 2-byte IBM scan codes
# CHR$(0) + CHR$(72/75/77/80). Permitted under the MIT License.
sccmap_patches = {
    0xB523: 0x9E,  # Scan code 48H (Up)
    0xB526: 0x9D,  # Scan code 4BH (Left)
    0xB528: 0x9C,  # Scan code 4DH (Right)
    0xB52B: 0x9F,  # Scan code 50H (Down)
}
for offset, expected_byte in sccmap_patches.items():
    if data[offset] != expected_byte:
        raise SystemExit(
            f"Unexpected byte at 0x{offset:x}: 0x{data[offset]:02x} != 0x{expected_byte:02x}"
        )
    data[offset] = 0x00

with open(out_path, "wb") as f:
    f.write(data)
PY

CHECKSUM_FILE="$ROOT_DIR/vendor/SHA256SUMS"
FILES=(
  "vendor/emulators/LICENSE"
  "vendor/emulators/emulators.js"
  "vendor/emulators/wdosbox.js"
  "vendor/emulators/wdosbox.wasm"
  "vendor/gwbasic/LICENSE"
  "vendor/gwbasic/GWBASICA.EXE"
)

if [[ -f "$CHECKSUM_FILE" ]]; then
  echo "Verifying against existing SHA-256 checksums..."
  (cd "$ROOT_DIR" && shasum -a 256 -c "$CHECKSUM_FILE")
else
  echo "Writing SHA-256 checksums to vendor/SHA256SUMS..."
  (cd "$ROOT_DIR" && shasum -a 256 "${FILES[@]}" > "$CHECKSUM_FILE")
  cat "$CHECKSUM_FILE"
fi

echo "Done. Vendored runtime assets are ready."
