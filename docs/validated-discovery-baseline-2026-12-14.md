# VIDIK Validated Discovery Baseline — 2026-12-14

## Baseline identity

- Validated discovery commit: `b04d0142118f95dc23fd3f6d30950e1dd8c870c9`
- Preserved reference branch: `baseline/validated-discovery-2026-12-14`
- Original production baseline: `8790ba4a79987b34f61473cad3952e16d4d6c1ae`
- Source-discovery foundation merged to `main`: `c9c31938446d51ad3f2cf827cf1be1fdc8059ad0` (PR #316)
- Capture/replay layer: PR #319, pending validation against the updated main branch
- No production deployment is implied by this baseline.

## Validation evidence

At commit `b04d0142118f95dc23fd3f6d30950e1dd8c870c9`:

- VIDIK Intelligence Completion v1 passed: [run 49284085775](https://github.com/timstankovic13-creator/VIDIK/actions/runs/49284085775).
- VIDIK PR CI Orchestrator passed: [run 49284085779](https://github.com/timstankovic13-creator/VIDIK/actions/runs/49284085779).
- The 100-problem live discovery battery completed.
- Live capture stored 4,586 response records (approximately 38.9 MB), with zero dropped records and zero capture omissions.
- Offline replay reproduced the captured benchmark-result SHA-256 digest.
- PostgreSQL lifecycle, tenant isolation, and audit acceptance passed.

## 100-problem discovery findings

- 59 STRONG
- 15 USEFUL-INCOMPLETE
- 26 BLOCKED
- Zero detected candidate-quality defects.
- 26 blocked problems produced no candidates.

These grades are automated discovery-quality measurements, not expert approval of interventions or proof of causal effectiveness. The 26 blocked problems remain an open engineering target. Provider availability, catalogue coverage, extraction, and semantic relevance must be diagnosed separately; relevance standards must not be weakened to improve the score.

## Replay contract

Replay is offline and fails closed for unmatched requests, corrupted or omitted bodies, incomplete captures, and benchmark-result digest mismatch. Optional/retry branch responses may remain unused and are reported diagnostically. A matching governed benchmark digest demonstrates equivalent benchmark output from captured responses; it does not claim byte-for-byte identity of every provider call path.

## Known scope boundary

This is a reproducible HTTP-boundary test fixture, not a durable multi-tenant source archive. Encrypted object storage, retention policy, tenant authorization, and PostgreSQL source-catalogue persistence remain separate work.

## Next engineering phase

1. Revalidate PR #319 against the updated `main` after PR #316's merge.
2. Merge PR #319 only after the updated integration workflows pass.
3. Begin targeted recovery of the 26 blocked problems, preserving candidate relevance and evidence standards.
4. Keep production deployment separate and require explicit approval.
