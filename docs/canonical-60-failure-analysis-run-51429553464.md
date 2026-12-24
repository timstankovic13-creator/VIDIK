# Canonical 60 failure analysis — run 51429553464

Date: 2026-12-23  
Commit: `502a850ce524b284119b68b629bb2a9d85af0052`  
Status: failed quality gate; diagnostic run completed successfully. No merge/deployment.

## Result

- STRONG: **31**
- USEFUL-INCOMPLETE: **22**
- BLOCKED: **7**
- NO-RESULT: **0**
- All 60 case subtests completed; the quality assertion failed because the gate requires 60 STRONG.

The focused suite passed (146/146), and the live 12-problem evidence-provider sample passed. The canonical quality stage failed at `tests/discovery-quality-60-baseline.test.js:473`: expected 60 STRONG, received 31.

## All non-STRONG cases

| Workspace / jurisdiction | Problem | Grade | Candidates | Observed families | Missing expected families |
|---|---|---:|---:|---|---|
| municipal / CA | reduce violent crime | USEFUL-INCOMPLETE | 2 | public-safety, health-service, economic-support, infrastructure | — |
| municipal / CA | reduce pedestrian injuries | USEFUL-INCOMPLETE | 3 | mobility-safety | public-safety |
| municipal / CA | reduce homelessness | USEFUL-INCOMPLETE | 1 | housing | — |
| municipal / CA | reduce traffic congestion | USEFUL-INCOMPLETE | 1 | other | mobility-safety |
| municipal / CA | reduce construction permitting delays | USEFUL-INCOMPLETE | 1 | regulatory | — |
| municipal / US | reduce school absenteeism | BLOCKED | 0 | — | education |
| municipal / US | reduce eviction filings | USEFUL-INCOMPLETE | 1 | housing | — |
| municipal / AU | reduce bushfire smoke exposure | USEFUL-INCOMPLETE | 2 | climate-resilience | health-service |
| business / US | reduce customer churn | BLOCKED | 0 | — | economic-support |
| business / US | reduce employee turnover | BLOCKED | 0 | — | employment |
| business / US | reduce workplace injuries | USEFUL-INCOMPLETE | 4 | employment | public-safety |
| business / CA | reduce supply chain disruption | USEFUL-INCOMPLETE | 1 | economic-support | — |
| business / CA | reduce energy costs | BLOCKED | 0 | — | economic-support, energy |
| business / UK | improve hiring success | USEFUL-INCOMPLETE | 1 | employment | — |
| business / AU | reduce delivery delays | USEFUL-INCOMPLETE | 1 | economic-support | infrastructure |
| business / US | increase employee training completion | BLOCKED | 0 | — | employment |
| business / CA | improve accessibility for customers with disabilities | USEFUL-INCOMPLETE | 1 | accessibility | — |
| community / US | reduce youth violence | USEFUL-INCOMPLETE | 1 | public-safety, health-service, employment, infrastructure | education |
| community / AU | reduce wildfire evacuation barriers | USEFUL-INCOMPLETE | 3 | climate-resilience | — |
| research / UK | evaluate interventions to reduce homelessness | USEFUL-INCOMPLETE | 1 | housing | — |
| research / US | study interventions to reduce pedestrian injuries | USEFUL-INCOMPLETE | 2 | mobility-safety | — |
| research / US | study workforce displacement from automation | USEFUL-INCOMPLETE | 3 | employment | — |
| research / CA | study energy poverty interventions | BLOCKED | 0 | — | economic-support, energy |
| research / AU | study interventions to improve rural mobility | BLOCKED | 0 | — | mobility-safety |
| enterprise / US | reduce digital access gaps | USEFUL-INCOMPLETE | 1 | economic-support, digital-access | — |
| enterprise / CA | reduce employee burnout | USEFUL-INCOMPLETE | 2 | other | employment |
| enterprise / CA | improve remote service delivery | USEFUL-INCOMPLETE | 1 | other | — |
| enterprise / UK | reduce regulatory compliance delays | USEFUL-INCOMPLETE | 1 | regulatory | — |
| enterprise / CA | reduce accessibility barriers in digital services | USEFUL-INCOMPLETE | 2 | accessibility | — |

## Blocked-case retrieval evidence

- **reduce school absenteeism (municipal/US)** — us-open-data-program-discovery: 1 records, 1 extracted, 0 failed queries; openaire-graph: 20 records, 0 extracted, 0 failed queries; crossref-works: 40 records, 0 extracted, 0 failed queries.
- **reduce customer churn (business/US)** — us-open-data-program-discovery: 0 records, 0 extracted, 0 failed queries; openaire-graph: 20 records, 0 extracted, 0 failed queries; crossref-works: 40 records, 0 extracted, 0 failed queries.
- **reduce employee turnover (business/US)** — us-open-data-program-discovery: 15 records, 1 extracted, 0 failed queries; openaire-graph: 20 records, 0 extracted, 0 failed queries; crossref-works: 40 records, 0 extracted, 0 failed queries.
- **reduce energy costs (business/CA)** — ca-program-discovery: 27 records, 8 extracted, 0 failed queries; ca-ontario-program-discovery: 1 records, 0 extracted, 2 failed queries; openaire-graph: 20 records, 0 extracted, 0 failed queries; crossref-works: 40 records, 0 extracted, 0 failed queries.
- **increase employee training completion (business/US)** — us-open-data-program-discovery: 15 records, 0 extracted, 0 failed queries; openaire-graph: 20 records, 0 extracted, 0 failed queries; crossref-works: 40 records, 0 extracted, 0 failed queries.
- **study energy poverty interventions (research/CA)** — ca-program-discovery: 14 records, 1 extracted, 0 failed queries; ca-ontario-program-discovery: 0 records, 0 extracted, 1 failed queries; openaire-graph: 20 records, 0 extracted, 0 failed queries; crossref-works: 40 records, 0 extracted, 0 failed queries.
- **study interventions to improve rural mobility (research/AU)** — sa-open-data-program-discovery: 0 records, 0 extracted, 0 failed queries; vic-open-data-program-discovery: 0 records, 0 extracted, 0 failed queries; openaire-graph: 20 records, 0 extracted, 0 failed queries; crossref-works: 40 records, 0 extracted, 0 failed queries.

## Diagnosis

1. **Taxonomy and relevance gaps:** school absenteeism produced an extracted attendance-mentoring lead from the US catalogue, but the candidate was not retained by the problem-relevance gate. The municipal/research domain inference did not explicitly map education/attendance to the expected education family.
2. **Workforce vocabulary gaps:** employee turnover and employee training completion were using incomplete business profiles. Catalogue searches were too generic and surfaced unrelated retention/LMS records.
3. **Energy intervention extraction:** Canadian catalogue results included existing-building commissioning material describing recommissioning/retro-commissioning, but the extraction vocabulary did not reliably recognize these as actionable energy interventions. Ontario catalogue requests also returned 502/409 errors in this run.
4. **Source coverage gaps:** customer churn and rural mobility had no relevant intervention leads from the configured source set. Literature indexes returned records but no controlled, relevant intervention candidates. This is not fixed by loosening relevance thresholds.
5. **Family breadth remains weak:** several incomplete cases had relevant candidates but only one observed intervention family, or did not hit expected intervention classes. The STRONG gate remains unchanged.

## Changes made after this run (not yet validated by a new 60-case run)

- Added explicit education-domain inference for municipal and research cases.
- Added school-absenteeism relevance terms for attendance mentoring, school attendance interventions, family outreach, early-warning systems and transport support.
- Added specific business discovery profiles and relevance terms for employee turnover and employee training completion.
- Added extraction and relevance support for building commissioning, recommissioning, retro-commissioning, energy audits and related energy interventions.
- Added regression assertions for these cases.

These changes are on the active PR feature branch. They are not certified until the focused suite and canonical 60-case battery run against the new head.

## Next required validation

1. Focused discovery/provider regression suite.
2. Live 12-problem provider sample.
3. Canonical 60-case battery with unchanged thresholds.
4. Review all non-STRONG cases and rejected-record samples; then independent random 60 holdout.
