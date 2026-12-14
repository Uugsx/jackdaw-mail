#!/usr/bin/env bash
# Обновляет Casks/jackdaw-mail.rb в Homebrew-тапе: version и sha256 DMG выпуска.
# Использование: homebrew-tap-bump.sh <tag vX.Y.Z> <owner/repo> <tap git url>
set -euo pipefail

TAG="${1:?tag}"
REPO="${2:?owner/repo}"
TAP_URL="${3:?tap url}"
VERSION="${TAG#v}"
DMG="jackdaw-mail-${VERSION}.dmg"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

curl -fsSL -o "$WORK/$DMG" "https://github.com/${REPO}/releases/download/${TAG}/${DMG}"
SHA="$(shasum -a 256 "$WORK/$DMG" | cut -d' ' -f1)"
export VERSION SHA

git clone --depth 1 "$TAP_URL" "$WORK/tap"
CASK="$WORK/tap/Casks/jackdaw-mail.rb"
perl -pi -e 's/^(  version ").*(")$/$1$ENV{VERSION}$2/; s/^(  sha256 ").*(")$/$1$ENV{SHA}$2/' "$CASK"

grep -q "version \"${VERSION}\"" "$CASK" && grep -q "sha256 \"${SHA}\"" "$CASK" || {
  echo "::error::cask не обновился" >&2
  exit 1
}

cd "$WORK/tap"
if git diff --quiet; then
  echo "Тап уже на ${VERSION}."
  exit 0
fi
git config user.name "jackdaw-release-bot"
git config user.email "noreply@jackdaw-mail.pro"
git commit -qam "jackdaw-mail ${VERSION}"
git push origin HEAD:main
echo "Тап обновлён до ${VERSION}."
