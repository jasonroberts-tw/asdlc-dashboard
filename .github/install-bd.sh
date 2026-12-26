#!/bin/sh
# Installs the bd release the tests run against into ~/.local/bin, for macOS and Linux runners.
# To move to another release, change the version and take the new sums from its checksums.txt.
set -eu

version=1.3.1

case "$(uname -s)-$(uname -m)" in
  Darwin-arm64)
    platform=darwin_arm64
    sum=508ba807996e2b9c992c538a6f405f2fc7d2e16cf8b4e5b0d1bf9fe860367007
    ;;
  Darwin-x86_64)
    platform=darwin_amd64
    sum=13bddb0b4774503d97d57e94204acc2b7c6b775fecc22fa38bc1b831718e234d
    ;;
  Linux-aarch64)
    platform=linux_arm64
    sum=c3b32c71a6c0cd6358a12c28272b17e6818db991da192f87df52339c222e423a
    ;;
  Linux-x86_64)
    platform=linux_amd64
    sum=3219443a9734b89b93fb16ee8d65844759fa1b3cd3cf139c606b7353cfb0715c
    ;;
  *)
    echo "No bd release for $(uname -s) $(uname -m)" >&2
    exit 1
    ;;
esac

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

curl -fsSL --retry 3 -o "$work/bd.tar.gz" \
  "https://github.com/steveyegge/beads/releases/download/v$version/beads_${version}_$platform.tar.gz"
if command -v sha256sum >/dev/null; then
  echo "$sum  $work/bd.tar.gz" | sha256sum -c -
else
  echo "$sum  $work/bd.tar.gz" | shasum -a 256 -c -
fi
mkdir "$work/bd"
tar -xzf "$work/bd.tar.gz" -C "$work/bd"

bin="$HOME/.local/bin"
mkdir -p "$bin"
install -m 755 "$(find "$work/bd" -type f -name bd | head -n 1)" "$bin/bd"
if [ -n "${GITHUB_PATH:-}" ]; then echo "$bin" >> "$GITHUB_PATH"; fi
"$bin/bd" version
