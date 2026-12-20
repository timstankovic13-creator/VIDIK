'use strict';

/**
 * Federated expansion inventory. These are discovery leads, NOT active
 * connectors or evidence. Activation requires an adapter, licensing review,
 * rate policy, provenance mapping and focused tests.
 */
const FEDERATED_SOURCE_CANDIDATES = Object.freeze([
  {
    candidateId: 'us-epa-envirofacts', provider: 'US Environmental Protection Agency', jurisdiction: 'US',
    roles: ['local-baseline', 'problem-outcome', 'constraints-feasibility'],
    evidenceRole: 'environmental-baseline-and-compliance-context', candidateDiscovery: false, causalEffectEvidence: false,
    accessState: 'public-api-documented', accessMethod: 'epa-envirofacts-rest',
    discoveryUrl: 'https://www.epa.gov/enviro/envirofacts-data-service-api',
    apiRoot: 'https://data.epa.gov/dmapservice/', integrationState: 'adapter-not-implemented',
    ingestionAllowed: false,
    gate: 'Implement schema-aware queries, pagination and dataset provenance; baseline/outcome only by default.'
  },
  {
    candidateId: 'us-nih-reporter', provider: 'US National Institutes of Health RePORTER', jurisdiction: 'US',
    roles: ['intervention-universe', 'implementation'],
    evidenceRole: 'funded-research-project-lead', candidateDiscovery: 'project-lead-only', causalEffectEvidence: false,
    reuseStatus: 'record-level-review-required',
    accessState: 'public-api-documented', accessMethod: 'nih-reporter-search-api',
    discoveryUrl: 'https://api.reporter.nih.gov/',
    apiRoot: 'https://api.reporter.nih.gov/v2/projects/search', requestIntervalMs: 1000,
    integrationState: 'adapter-not-implemented', ingestionAllowed: false,
    gate: 'Implement POST search and pagination; respect one request per second; distinguish funded projects from outcome evidence and verify record-level reuse terms.'
  },
  {
    candidateId: 'us-census-qwi', provider: 'US Census Bureau Quarterly Workforce Indicators', jurisdiction: 'US',
    roles: ['local-baseline', 'population-equity', 'problem-outcome'],
    evidenceRole: 'workforce-outcome-and-equity-baseline', candidateDiscovery: false, causalEffectEvidence: false,
    accessState: 'public-api-documented', accessMethod: 'census-qwi-api',
    discoveryUrl: 'https://www.census.gov/data/developers/data-sets/qwi.html',
    apiRoot: 'https://api.census.gov/data/timeseries/qwi/', integrationState: 'adapter-not-implemented',
    ingestionAllowed: false,
    gate: 'Requires a Census API key; preserve geography, industry, worker-demographic and time-series dimensions; baseline/outcome only.'
  },
  {
    candidateId: 'ca-statcan-lode', provider: 'Statistics Canada Linkable Open Data Environment', jurisdiction: 'CA',
    roles: ['local-baseline', 'population-equity', 'geospatial-context'],
    evidenceRole: 'geospatial-and-population-baseline-context', candidateDiscovery: false, causalEffectEvidence: false,
    license: 'Open Government Licence - Canada (LODE collection; verify dataset notice)',
    accessState: 'catalogue-discovery', accessMethod: 'lode-dataset-discovery',
    discoveryUrl: 'https://www.statcan.gc.ca/en/developers/wds',
    integrationState: 'api-and-reuse-review', ingestionAllowed: false,
    gate: 'Confirm current LODE distribution/API access and dataset-specific licence before implementation.'
  },
  {
    candidateId: 'ca-business-benefits-finder', provider: 'Innovation, Science and Economic Development Canada', jurisdiction: 'CA',
    roles: ['intervention-universe', 'cost-resource', 'implementation'],
    evidenceRole: 'human-reviewed-business-program-discovery', candidateDiscovery: 'manual-only', causalEffectEvidence: false,
    accessState: 'human-discovery-only', accessMethod: 'business-benefits-finder',
    discoveryUrl: 'https://innovation.canada.ca/', integrationState: 'public-api-not-verified',
    ingestionAllowed: false,
    gate: 'Do not scrape or ingest until a supported API and commercial reuse terms are confirmed.'
  },
  {
    candidateId: 'uk-find-a-grant', provider: 'UK Government', jurisdiction: 'UK',
    roles: ['intervention-universe', 'cost-resource', 'implementation'],
    evidenceRole: 'authorized-grant-opportunity-discovery', candidateDiscovery: 'authorized-interface-only', causalEffectEvidence: false,
    accessState: 'controlled-integration', accessMethod: 'find-a-grant',
    discoveryUrl: 'https://www.find-government-grants.service.gov.uk/',
    integrationState: 'third-party-api-not-verified', ingestionAllowed: false,
    gate: 'Obtain an authorized interface and reuse terms before automated ingestion.'
  },
  {
    candidateId: 'uk-dfe-apprenticeship-display-adverts', provider: 'UK Department for Education Apprenticeship Service',
    jurisdiction: 'UK-ENG', roles: ['intervention-universe', 'implementation'],
    evidenceRole: 'live-apprenticeship-vacancy-opportunity-lead',
    candidateDiscovery: 'opportunity-lead-only', causalEffectEvidence: false,
    accessState: 'documented-api-key-required', accessMethod: 'dfe-display-advert-api-v2',
    discoveryUrl: 'https://developer.apprenticeships.education.gov.uk/',
    apiRoot: 'https://api.apprenticeships.education.gov.uk/vacancies/',
    requestBudget: '150 requests per 5 minutes', updateFrequency: 'live vacancies; API versioned',
    reuseStatus: 'commercial-data-reuse-terms-not-verified',
    integrationState: 'adapter-not-implemented', ingestionAllowed: false,
    gate: 'API is documented and returns vacancy adverts, not a governed programme catalogue. Standalone callers need an API key; 150 requests per five minutes is documented. Do not ingest until commercial reuse terms, record fields and retention rights are confirmed. Vacancy records are opportunity leads only, never causal or outcome evidence.'
  },
  {
    candidateId: 'au-training-gov-national-register', provider: 'Australian Government National Training Register',
    jurisdiction: 'AU', roles: ['intervention-universe', 'implementation'],
    evidenceRole: 'training-standard-and-provider-catalogue-context',
    candidateDiscovery: 'programme-standard-context-only', causalEffectEvidence: false,
    accessState: 'free-web-service-with-production-account-approval', accessMethod: 'training-gov-au-soap-read-only-web-service',
    discoveryUrl: 'https://training.gov.au/support/connecting-your-system-traininggovau-apis-1',
    apiRoot: 'https://ws.sandbox.training.gov.au/',
    requestBudget: 'production access requires a read-only web-service account; no published request quota verified',
    updateFrequency: 'registered training products and RTO scope; freshness/version fields require schema verification',
    reuseStatus: 'commercial-data-reuse-terms-not-verified',
    integrationState: 'adapter-not-implemented', ingestionAllowed: false,
    gate: 'Official documentation describes free SOAP web services, sandbox access and production read-only account setup. Records describe training products and registered providers, not funded support programmes or employer-level interventions. Do not ingest until production access, schema, freshness and commercial reuse terms are confirmed.'
  },
]);

function federatedSourceCandidates({ jurisdiction = null, roles = [] } = {}) {
  const requestedRoles = new Set(roles.map(role => String(role).toLowerCase()));
  return FEDERATED_SOURCE_CANDIDATES.filter(candidate =>
    (!jurisdiction || candidate.jurisdiction === jurisdiction) &&
    (!requestedRoles.size || candidate.roles.some(role => requestedRoles.has(role)))
  ).map(candidate => ({ ...candidate, roles: [...candidate.roles] }));
}

module.exports = { FEDERATED_SOURCE_CANDIDATES, federatedSourceCandidates };
