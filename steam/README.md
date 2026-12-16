# Steamworks review checks

[Section counts](review-counts.json) from the [Steamworks review guide](https://partner.steamgames.com/doc/store/review_process) on 8 December 2026

Keep downloaded pages in `steam/docs/` and their index in `steam/index.json` on your own machine. Git ignores both paths.

Run `node tools/review-coverage.mjs --check` from the repository root to check the [published table](../docs/proofs.md). The tool reads the local guide when available and uses the saved counts in a fresh clone.

Before pushing, run this from the repository root. An empty result means neither path appears in the branch history.

```sh
git rev-list --full-history -1 HEAD -- steam/docs steam/index.json
```
