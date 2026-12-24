# New-source experiment from the 60/60 baseline

## Purpose
Evaluate the proposed additive evidence/intervention sources without inheriting the current integration candidate's unrelated changes or regressions.

## Immutable starting point
- Baseline commit: 0c44b8dd5032460d4cbf5a1fcc9244bb0e27b98c
- Starting branch: experiment/new-sources-from-60-60-baseline
- The baseline branch and main are not modified by this experiment.

## Comparison design
1. Re-run the unchanged canonical 60-case suite from this baseline and preserve its complete output as the control. If it does not reproduce 60/60, stop: the control is not valid and diagnose that before adding sources.
2. Add only the new source integrations, one source family at a time, with no unrelated refactors, scheduler changes, relevance threshold changes, or case-profile changes.
3. For every source, record: endpoint and access method; licence/terms and commercial-use status; live availability; pagination; freshness; record identifiers; deduplication; extraction yield; relevance decisions; source-family independence; request budget; provider failure class.
4. Run the same canonical 60 cases with the same seed, budgets, thresholds, and environment. Compare case-by-case against the control.
5. Report deltas: STRONG / USEFUL-INCOMPLETE / BLOCKED / NO-RESULT, cases improved/regressed/unchanged, intervention-family coverage, evidence coverage, cost/latency, rejected-record reasons, and provider failures.
6. Only retain sources that improve valid evidence or intervention coverage without reducing relevance, independence, auditability, or reliability.

## Candidate source families
- Campbell systematic reviews / runtime source catalogue
- Experiment Society civic-experiment registry
- CrimeSolutions (pilot only until endpoint, schema, pagination, freshness, and terms are verified)
- Results First / What Works Clearinghouse where access and terms permit
- Procurement, grants, contracts, and implementation evidence only where structured data and reuse terms are verified

Crossref/OpenAIRE/OpenAlex are literature discovery sources, not intervention registries. They must not be counted as intervention leads without validated underlying intervention evidence.

## Guardrails
- Do not merge or deploy.
- Do not alter the 60/60 baseline or main.
- Do not weaken quality thresholds or relabel weak/irrelevant leads as successes.
- Do not combine this experiment with the current failing integration branch.
- Keep each source-family addition separately attributable and reversible.
