#!/bin/bash
# Builds the Mac app, signs it, has Apple notarize it, and puts it in a disk image ready to share.
# Publishes nothing: the last lines say how.
#
# No name, account or password belongs in this file. They stay in the keychain of the Mac that runs it:
#   - a "Developer ID Application" certificate, with its private key;
#   - a notarytool profile, saved once with: xcrun notarytool store-credentials fluffice
# NOTARY_PROFILE=other uses another profile, SIGNING_IDENTITY=... another certificate.
set -euo pipefail

cd "$(dirname "$0")/src-tauri"
export PATH="$HOME/.cargo/bin:$PATH"
TAURI_CLI='@tauri-apps/cli@2.13.1'
PROFILE="${NOTARY_PROFILE:-fluffice}"

step() { printf '\n== %s\n' "$1"; }
fail() { echo "$1" >&2; exit 1; }

step "Checking what is needed"
[ "$(uname -s)-$(uname -m)" = Darwin-arm64 ] || fail "This needs a Mac with Apple silicon."
[ -z "$(git status --porcelain -- .. ../../public)" ] || fail "Commit your changes to app/ and public/ first: a release is built from a commit."
# The certificate's fingerprint, so that its owner's name is not needed here.
IDENTITY="${SIGNING_IDENTITY:-$(security find-identity -v -p codesigning | awk '/Developer ID Application/ { print $2; exit }')}"
[ -n "$IDENTITY" ] || fail "No valid \"Developer ID Application\" certificate in the keychain."
xcrun notarytool history --keychain-profile "$PROFILE" >/dev/null 2>&1 || fail "The notarytool profile \"$PROFILE\" does not work. Save it with: xcrun notarytool store-credentials $PROFILE"
VERSION=$(node -p 'JSON.parse(fs.readFileSync("tauri.conf.json", "utf8")).version')
COMMIT=$(git rev-parse HEAD)
BUNDLE="$PWD/target/release/bundle"
APP="$BUNDLE/macos/Fluffice.app"
DMG="$BUNDLE/dmg/Fluffice_${VERSION}_aarch64.dmg"
WORK=$(mktemp -d)
trap 'hdiutil detach -quiet "$WORK/mnt" 2>/dev/null || true; rm -rf "$WORK"' EXIT

# Apple answers in a few minutes, sometimes much later. Its report is shown when it refuses.
notarize() {
  local answer id status
  answer=$(xcrun notarytool submit "$1" --keychain-profile "$PROFILE" --wait --output-format json)
  id=$(node -p 'JSON.parse(process.argv[1]).id' "$answer")
  status=$(node -p 'JSON.parse(process.argv[1]).status' "$answer")
  echo "Apple's answer: $status"
  [ "$status" = Accepted ] || { xcrun notarytool log "$id" --keychain-profile "$PROFILE"; exit 1; }
}

step "Running the tests"
cargo test --locked

step "Building and signing version $VERSION"
# Without these, Tauri only signs: notarization is done below, from the keychain.
unset APPLE_ID APPLE_PASSWORD APPLE_TEAM_ID APPLE_API_KEY APPLE_API_ISSUER APPLE_API_KEY_PATH APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD
# Rust writes the path of its source files in the app, for its error messages: hide the home folder, which names its owner.
export CARGO_ENCODED_RUSTFLAGS="--remap-path-prefix=$HOME=/build"
APPLE_SIGNING_IDENTITY="$IDENTITY" npx --yes "$TAURI_CLI" build --bundles app
! LC_ALL=C grep -rqaF "$HOME" "$APP" || fail "The app contains the path of your home folder."
codesign --verify --deep --strict "$APP"
[[ "$(codesign -d --entitlements - "$APP" 2>/dev/null)" == *com.apple.security.automation.apple-events* ]] || fail "The app may not send Apple events: a click could not pick a Terminal tab."

step "Having Apple check the app"
ditto -c -k --keepParent --sequesterRsrc "$APP" "$WORK/Fluffice.zip"
notarize "$WORK/Fluffice.zip"
xcrun stapler staple -q "$APP"

step "Making the disk image, and having Apple check it too"
mkdir -p "$WORK/image" "$BUNDLE/dmg"
ditto "$APP" "$WORK/image/Fluffice.app"
ln -s /Applications "$WORK/image/Applications"
hdiutil create -quiet -volname Fluffice -srcfolder "$WORK/image" -fs HFS+ -format UDZO -ov "$DMG"
# The keychain sometimes does not answer, after the long wait for Apple: try again before giving up.
for try in 1 2 3; do
  codesign --force --sign "$IDENTITY" --timestamp "$DMG" && break
  [ "$try" -lt 3 ] || fail "The disk image could not be signed. If macOS asks for access to your key, choose Always Allow."
  sleep 5
done
notarize "$DMG"
xcrun stapler staple -q "$DMG"

step "Opening it as a download"
cp "$DMG" "$WORK/download.dmg"
xattr -w com.apple.quarantine "0081;$(printf %x "$(date +%s)");Safari;$(uuidgen)" "$WORK/download.dmg"
spctl --assess --type open --context context:primary-signature "$WORK/download.dmg"
mkdir "$WORK/mnt"
hdiutil attach -quiet -nobrowse -readonly -mountpoint "$WORK/mnt" "$WORK/download.dmg"
spctl --assess --type execute "$WORK/mnt/Fluffice.app"
xcrun stapler validate -q "$WORK/mnt/Fluffice.app"

step "Ready: $DMG"
cat <<END
Try it, then publish it:
  gh release create app-v$VERSION "$DMG" --target $COMMIT --title "Fluffice app $VERSION" --generate-notes
Then point the download of the page to it: DMG and the size, in build.mjs on the gh-pages branch.
END
