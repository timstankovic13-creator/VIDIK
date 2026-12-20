# Business and apprenticeship source-contract checkpoint

**Reviewed against main:** `c967fb14ebe7a0e43d9745077d30e9a7262fe10a` (20 December 2026)
**Decision:** no production adapter is justified by the currently verified contracts. Two official sources are recorded as gated candidates for future work.

## Why no adapter was activated

The requirement is not merely a searchable endpoint. A production source must have a documented stable access method, commercial reuse permission for the fields VIDIK will retain and display, usable programme/intervention-level records, adequate freshness, stable identity, and a clear evidence role. An API's existence does not establish data reuse rights or intervention effectiveness.

### UK Department for Education Apprenticeship Service — Display Advert API v2

Official developer documentation: https://developer.apprenticeships.education.gov.uk/

Verified:
- REST API returning JSON; API version is supplied with the `X-Version` header.
- A standalone consumer can obtain an API key by creating an account; requests require `Ocp-Apim-Subscription-Key`.
- Version 2 supports adverts available in multiple locations; the developer page says migration to v2 was required by 1 April 2026.
- Published rate limit: 150 requests per five-minute period; HTTP 429 is the limit response.
- The endpoint is explicitly a display-advert API for Find an apprenticeship vacancies.

Not verified:
- A commercial data-reuse licence or permission to retain and redistribute advert content in a commercial decision product.
- A programme-level record contract beyond live vacancy adverts.
- Durable record-retention rights or a complete historical/freshness contract.

Evidence-role decision: vacancy/opportunity lead only. A vacancy is not an intervention programme, implementation evaluation, outcome baseline, or causal-effect estimate. No API key was requested or stored, and no endpoint was called.

Additional historical API reference: https://github.com/SkillsFundingAgency/das-apprenticeship-programs-api. This repository is archived (9 July 2021); its MIT licence covers the client code, not necessarily the underlying government data. It is not treated as a current supported contract.

### Australian National Training Register (training.gov.au)

Official access documentation: https://training.gov.au/support/connecting-your-system-traininggovau-apis-1

Verified:
- Official documentation describes SOAP web services for external-system downloads.
- Sandbox access is documented; production read-only web-service account access is set up by the service after sandbox setup/testing.
- The service is described as free of charge.
- The National Training Register contains nationally recognised training products and registered training organisations and their approved delivery scope.

Not verified:
- A commercial reuse licence covering extraction, retention, redistribution and display of the relevant fields.
- A current complete production schema/contract and published rate limits.
- That training-product/provider records describe funded support programmes or employer-level interventions rather than standards and delivery capacity.

Evidence-role decision: training-standard/provider catalogue context only. It can help establish what training is recognised and who is authorised to deliver it; it does not establish programme participation, programme implementation, outcomes, or causal effects. No production account was requested and no endpoint was called.

## Other sources considered

- US RAPIDS: DOL describes program-level and apprentice-level information in RAPIDS, but its public-use file is aggregate and the underlying program data is access-controlled. The data.gov RAPIDS dataset metadata lists access as non-public and rights as unavailable. Not a usable public programme-record adapter.
  - https://www.dol.gov/agencies/oasam/centers-offices/ocio/privacy/eta/rapids
  - https://catalog.data.gov/dataset/registered-apprenticeship-partners-information-database-system-rapids-dataset
- Canadian ESDC Inventory of Essential Skills and Apprenticeship Tools and Programs: downloadable CSV resources under the Open Government Licence - Canada, but metadata describes an inventory of tools/resources, with maintenance “as needed” and original publication in 2017. It is not a current authoritative programme/intervention register.
  - https://open.canada.ca/data/dataset/1258aa2b-6f80-4fc3-b1f6-640742275747
- Ontario apprenticeship dataset: annual CSV with demographic counts, approved sponsors and delivery agents, not programme intervention descriptions or individual programme records.
  - https://open.canada.ca/data/en/dataset/f7cd759c-958d-4c76-866f-a94f89df8a65

## Evidence-role firewall

VIDIK must keep these record types distinct:
1. **Project lead:** a project or award record indicates an activity was funded or proposed; it does not prove implementation or success.
2. **Grant opportunity:** an offer of funding is not an intervention delivered.
3. **Programme/intervention description:** describes eligibility, delivery, provider, duration, supports and mechanism; it does not establish an effect.
4. **Implementation evidence:** confirms delivery, dosage, fidelity, reach or participation; it does not by itself establish causality.
5. **Outcome baseline/monitoring:** describes observed conditions or trends; it is not causal attribution.
6. **Causal/effect evidence:** requires a separate, methodologically appropriate design and explicit causal evidence contract.

Do not count a vacancy, standard, provider, project, grant, implementation record, or outcome series as causal evidence. Do not inflate independent evidence-family counts by counting the same programme or linked records repeatedly.

## Engineering changes in this checkpoint

- Added two gated candidates to `js/federated-source-catalogue.js`.
- Added explicit role, access, rate-limit/access constraints, reuse status and activation gates.
- Extended `tests/source-catalogue-consistency.test.js` to assert that both remain disabled and cannot be promoted to causal evidence.
- No runtime connector, credential, scraper, paid dependency or source-registry activation was added.
- No candidate caps, query budgets, thresholds, retries, concurrency, tenant controls or 60-case workflow were changed.

## Next gate

A future adapter requires written or published official terms explicitly permitting commercial use and retention of the precise fields VIDIK needs, plus a current stable endpoint contract and evidence that the records describe concrete programmes/interventions. If either provider confirms these points, implement one bounded adapter on its own branch and run focused fixtures and source-catalogue consistency only before any broader certification.
