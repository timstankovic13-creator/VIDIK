'use strict';

const { validateSourceDescriptor, rankSources, DATA_DOMAINS } = require('./data-acquisition');

/** Governed discovery catalogue: entry points, not evidence claims. */
const SOURCE_REGISTRY = Object.freeze([
  {
    sourceId: 'ca-open-government', provider: 'Government of Canada Open Government Portal', jurisdiction: 'CA',
    domain: 'local-baseline', tier: 'official_machine_readable', accessMethod: 'ckan-action-api',
    url: 'https://open.canada.ca/data/en/api/3/action/package_search?q=',
    license: 'Open Government Licence - Canada', updateFrequency: 'varies', discoveryTags: ['municipal','provincial','federal','health','safety','transport','housing','environment','crime','public-safety']
  },
  {
    sourceId: 'ca-program-discovery', provider: 'Government of Canada Open Government Portal', jurisdiction: 'CA',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'ckan-action-api',
    url: 'https://open.canada.ca/data/en/api/3/action/package_search?q=',
    license: 'Open Government Licence - Canada', updateFrequency: 'varies', discoveryTags: ['municipal','provincial','federal','programs','services','health','safety','transport','housing','environment','crime','public-safety','employment','education','business']
  },
  {
    sourceId: 'ca-ontario-program-discovery', provider: 'Ontario Data Catalogue', jurisdiction: 'CA',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'ckan-action-api',
    url: 'https://data.ontario.ca/api/3/action/package_search?q=',
    requestIntervalMs: 1000, discoveryTags: ['ontario','municipal','provincial','programs','services','health','safety','transport','housing','environment','employment','education','business']
  },
  {
    sourceId: 'us-open-data-program-discovery', provider: 'Data.gov public Catalog JSON API', jurisdiction: 'US',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'public-json-search-api',
    url: 'https://api.gsa.gov/technology/datagov/v4/search',
    discoveryTags: ['municipal','programs','services','health','safety','transport','housing','environment','crime','public-safety','employment','education','business']
  },
  {
    sourceId: 'fema-hma-projects', provider: 'FEMA OpenFEMA Hazard Mitigation Assistance Projects', jurisdiction: 'US',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'odata-api',
    url: 'https://www.fema.gov/api/open/v4/HazardMitigationAssistanceProjects',
    discoveryTags: ['flood','flooding','coastal','stormwater','mitigation','climate','resilience','drainage']
  },
  {
    sourceId: 'fema-hma-subapplications', provider: 'FEMA OpenFEMA HMA Subapplications (FEMA GO)', jurisdiction: 'US',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'odata-api',
    url: 'https://www.fema.gov/api/open/v2/HmaSubapplications',
    discoveryTags: ['flood','flooding','coastal','stormwater','mitigation','climate','resilience','drainage']
  },
  {
    sourceId: 'fema-hma-project-site-inventories', provider: 'FEMA OpenFEMA HMA Project Site Inventories (FEMA GO)', jurisdiction: 'US',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'odata-api',
    url: 'https://www.fema.gov/api/open/v1/HmaSubapplicationsProjectSiteInventories',
    discoveryTags: ['flood','flooding','coastal','stormwater','mitigation','climate','resilience','drainage']
  },
  {
    sourceId: 'uk-gov-program-discovery', provider: 'GOV.UK Search API', jurisdiction: 'UK',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'govuk-search-api',
    url: 'https://www.gov.uk/api/search.json',
    discoveryTags: ['programs','services','health','safety','transport','housing','environment','crime','employment','education','business','digital','digital-access','internet','broadband','device','digital-inclusion','small-business','business']
  },
  {
    sourceId: 'uk-open-data-program-discovery', provider: 'UK Government Data Service', jurisdiction: 'UK',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'ckan-action-api',
    url: 'https://ckan.publishing.service.gov.uk/api/3/action/package_search?q=',
    discoveryTags: ['municipal','local-government','programs','services','health','safety','transport','housing','environment','crime','employment','education','business']
  },
  {
    sourceId: 'au-open-data-program-discovery', provider: 'Australian Government Data Catalogue', jurisdiction: 'AU',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'ckan-action-api',
    url: 'https://data.gov.au/data/api/3/action/package_search?q=',
    enabled: false, disabledReason: 'HTTP 503 for all 51 requests in the last certified 100-problem capture; re-enable only after live health validation.',
    discoveryTags: ['municipal','state','programs','services','health','safety','transport','housing','environment','crime','employment','education','business']
  },
  {
    sourceId: 'au-dewr-apprenticeship-support',
    provider: 'Australian Government Department of Employment and Workplace Relations',
    jurisdiction: 'AU', domain: 'intervention-universe', tier: 'official_publication',
    accessMethod: 'official-html-programme-page',
    url: 'https://www.dewr.gov.au/australian-apprenticeships/apprenticeship-support',
    license: 'CC BY 4.0 (DEWR website content; third-party material and marks excluded)',
    attribution: 'Commonwealth of Australia',
    requestIntervalMs: 2000, queryLimit: 1, updateFrequency: 'as-published',
    discoveryTags: ['apprenticeship','employment','workforce','training','construction','business','completion'],
    description: 'Official Australian Apprenticeships Incentive System and Apprentice Connect Australia Provider support information.'
  },
  {
    sourceId: 'au-austender-ocds', provider: 'Australian Government Department of Finance / AusTender',
    jurisdiction: 'AU', domain: 'cost-resource', tier: 'official_machine_readable',
    accessMethod: 'ocds-rest-api', url: 'https://api.tenders.gov.au/ocds/',
    license: 'CC BY 3.0 AU (Approach to Market materials excluded)',
    attribution: 'AusTender materials are released by the Department of Finance.',
    requestIntervalMs: 2000, updateFrequency: 'on-demand',
    queryTemplates: { dateSearchFields: ['contractPublished','contractStart','contractEnd','contractLastModified'], maxWindowDays: 1, excludedFields: ['tender.title','tender.documents'] },
    discoveryTags: ['procurement','contracts','supplier','cost','budget','agency','capital','services','business']
  },
  {
    sourceId: 'sa-open-data-program-discovery', provider: 'South Australian Government Data Directory',
    jurisdiction: 'SA', domain: 'intervention-universe', tier: 'official_machine_readable',
    accessMethod: 'ckan-action-api', url: 'https://data.sa.gov.au/data/api/3/action/package_search?q=',
    licensePolicy: 'package-allowlist', allowedLicenseIds: ['cc-by','cc-by-4.0','cc0','cc-zero','odc-pddl'],
    queryLimit: 2, requestIntervalMs: 1000,
    discoveryTags: ['municipal','state','programs','services','health','safety','transport','housing','environment','crime','employment','education','business']
  },
  {
    sourceId: 'vic-open-data-program-discovery', provider: 'DataVic Victorian Government Data Catalogue',
    jurisdiction: 'VIC', domain: 'intervention-universe', tier: 'official_machine_readable',
    accessMethod: 'ckan-action-api', url: 'https://discover.data.vic.gov.au/api/3/action/package_search?q=',
    licensePolicy: 'package-allowlist', allowedLicenseIds: ['cc-by','cc-by-4.0','cc0','cc-zero','odc-pddl'],
    queryLimit: 2, requestIntervalMs: 1000,
    discoveryTags: ['municipal','state','programs','services','health','safety','transport','housing','environment','crime','employment','education','business']
  },
  {
    sourceId: 'nz-open-data-program-discovery', provider: 'New Zealand Government Data Service', jurisdiction: 'NZ',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'ckan-action-api',
    url: 'https://catalogue.data.govt.nz/api/3/action/package_search?q=',
    discoveryTags: ['municipal','local-government','programs','services','health','safety','transport','housing','environment','crime','public-safety','employment','education','business']
  },
  {
    sourceId: 'ie-open-data-program-discovery', provider: 'Ireland Open Data Portal', jurisdiction: 'IE',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'ckan-action-api',
    url: 'https://data.gov.ie/api/3/action/package_search?q=',
    discoveryTags: ['municipal','local-government','programs','services','health','safety','transport','housing','environment','crime','public-safety','employment','education','business']
  },
  {
    sourceId: 'ca-procurement-program-discovery', provider: 'Government of Canada Open Government Portal', jurisdiction: 'CA',
    domain: 'cost-resource', tier: 'official_machine_readable', accessMethod: 'ckan-action-api',
    url: 'https://open.canada.ca/data/en/api/3/action/package_search?q=',
    license: 'Open Government Licence - Canada', updateFrequency: 'varies', discoveryTags: ['procurement','programs','services','cost','budget','municipal','health','safety','transport','housing','environment','employment','education','business']
  },
  {
    sourceId: 'oecd-local-data', provider: 'OECD Local Data Portal', jurisdiction: 'international',
    domain: 'population-equity', tier: 'official_structured', accessMethod: 'sdmx-api',
    url: 'https://sdmx.oecd.org/public/rest/data/OECD.CFE.EDS/',
    discoveryTags: ['municipal','demography','housing','services','transport','environment','economy','labour','finance','crime','public-safety']
  },
  {
    sourceId: 'world-bank-indicators', provider: 'World Bank', jurisdiction: 'international',
    domain: 'comparator-innovation', tier: 'official_structured', accessMethod: 'indicators-api',
    url: 'https://api.worldbank.org/v2/indicator',
    discoveryTags: ['development','poverty','health','economy','education','environment','subnational','crime','public-safety']
  },
  {
    sourceId: 'semantic-scholar-papers', provider: 'Semantic Scholar Academic Graph', jurisdiction: 'international',
    domain: 'causal-evidence', tier: 'independent_causal_research', accessMethod: 'paper-search-api',
    url: 'https://api.semanticscholar.org/graph/v1/paper/search', requestIntervalMs: 1000,
    license: 'Default API terms are non-commercial; disabled pending expanded commercial license', enabled: false,
    discoveryTags: ['research','literature','interventions','causal','systematic-review','implementation','crime','violent-crime','justice','policing','violence','public-safety','health','housing','environment','employment','education','business','mobility','climate','accessibility']
  },
  {
    sourceId: 'openalex-works', provider: 'OpenAlex', jurisdiction: 'international',
    domain: 'causal-evidence', tier: 'independent_causal_research', accessMethod: 'works-api',
    url: 'https://api.openalex.org/works?search=',
    discoveryTags: ['research','interventions','causal','systematic-review','implementation','crime','violent-crime','justice','policing','violence','public-safety','hot-spots','focused-deterrence','health','housing','environment','employment','education','business']
  },
  {
    sourceId: 'core-works', provider: 'CORE Open Access Research Aggregator', jurisdiction: 'international',
    domain: 'causal-evidence', tier: 'independent_causal_research', accessMethod: 'core-v3-works-search-api',
    url: 'https://api.core.ac.uk/v3/search/works/',
    requestIntervalMs: 2000,
    licensePolicy: 'commercial-approval-required; per-record content terms apply',
    discoveryTags: ['research','literature','interventions','causal','systematic-review','implementation','crime','violent-crime','justice','policing','violence','public-safety','health','housing','environment','employment','education','business','mobility','climate','accessibility','procurement']
  },
  {
    sourceId: 'pubmed-eutils', provider: 'U.S. National Library of Medicine / NCBI', jurisdiction: 'international',
    domain: 'causal-evidence', tier: 'independent_causal_research', accessMethod: 'eutils-api',
    url: 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=',
    requestIntervalMs: 1000,
    licensePolicy: 'public bibliographic metadata; abstracts subject to NLM/record-level reuse terms',
    discoveryTags: ['research','causal','clinical','health','mental-health','opioid','public-health','implementation','disease','patient','medical','healthcare','addiction','substance-use','overdose']
  },
  {
    sourceId: 'crossref-works', provider: 'Crossref', jurisdiction: 'international',
    domain: 'causal-evidence', tier: 'independent_causal_research', accessMethod: 'works-api',
    url: 'https://api.crossref.org/v1/works',
    license: 'CC0 bibliographic metadata; abstracts remain publisher/author copyrighted',
    discoveryTags: ['research','literature','bibliographic','causal','implementation','systematic-review','crime','violence','housing','health','environment','employment','education','business']
  },
  {
    sourceId: 'gdelt-doc-search', provider: 'GDELT DOC 2.0', jurisdiction: 'international',
    domain: 'intervention-universe', tier: 'secondary_discovery', accessMethod: 'public-news-search-api',
    url: 'https://api.gdeltproject.org/api/v2/doc/doc', queryLimit: 1, requestIntervalMs: 5000,
    license: 'Article metadata only; attribute GDELT; article content remains subject to publisher terms; no full text retained',
    discoveryTags: ['research','interventions','implementation','crime','violence','housing','health','environment','employment','education','business','mobility','climate','accessibility','procurement','public-service','digital-access']
  },
  {
    sourceId: 'openaire-graph', provider: 'OpenAIRE Graph', jurisdiction: 'international',
    domain: 'causal-evidence', tier: 'independent_causal_research', accessMethod: 'graph-v3-search-api',
    url: 'https://api.openaire.eu/graph/v3/research-products',
    requestIntervalMs: 60000,
    license: 'CC-BY OpenAIRE metadata; attribution required; raw graph data must not be redistributed',
    discoveryTags: ['research','literature','causal','implementation','systematic-review','crime','violence','housing','health','environment','employment','education','business','mobility','climate','accessibility','procurement']
  },
  {
    sourceId: 'europe-pmc', provider: 'Europe PMC', jurisdiction: 'international',
    domain: 'causal-evidence', tier: 'independent_causal_research', accessMethod: 'rest-literature-search-api', requestIntervalMs: 1000,
    url: 'https://www.ebi.ac.uk/europepmc/webservices/rest/search',
    discoveryTags: ['research','clinical','health','mental-health','opioid','public-health','hospital','patient','disability','accessibility','implementation']
  },
  {
    sourceId: 'who-gho-odata', provider: 'World Health Organization Global Health Observatory', jurisdiction: 'international',
    domain: 'population-equity', tier: 'official_structured', accessMethod: 'odata-api',
    url: 'https://ghoapi.azureedge.net/api/',
    discoveryTags: ['health','public-health','mortality','disease','environment','mental-health','opioid','population','equity']
  },
  {
    sourceId: 'campbell-evidence', provider: 'Campbell Collaboration', jurisdiction: 'international',
    domain: 'causal-evidence', tier: 'independent_causal_research', accessMethod: 'review-index',
    url: 'https://www.campbellcollaboration.org/reviews/',
    discoveryTags: ['crime','justice','social-welfare','education','climate','disability','business','violence','health','housing','employment']
  },
  {
    sourceId: 'campbell-crime-justice', provider: 'Campbell Collaboration Crime and Justice', jurisdiction: 'international',
    domain: 'causal-evidence', tier: 'independent_causal_research', accessMethod: 'review-index',
    url: 'https://www.campbellcollaboration.org/crime/reviews/',
    discoveryTags: ['violent-crime','crime','policing','hot-spots','focused-deterrence','violence','public-safety','justice']
  }
]);

function sourceRegistry({domains = DATA_DOMAINS, tags = [], jurisdiction = null} = {}) {
  const wanted = new Set(domains);
  const tagSet = new Set(tags.map(tag => String(tag).toLowerCase()));
  return rankSources(SOURCE_REGISTRY.filter(source =>
    source.enabled !== false && wanted.has(source.domain) &&
    (!jurisdiction || source.jurisdiction === jurisdiction || source.jurisdiction === 'international' ||
      (jurisdiction === 'AU' && ['ACT','NSW','NT','QLD','SA','TAS','VIC','WA'].includes(source.jurisdiction))) &&
    (!tagSet.size || source.discoveryTags.some(tag => tagSet.has(tag.toLowerCase())))
  ));
}

function validateRegistry() {
  return SOURCE_REGISTRY.map(source => {
    try { validateSourceDescriptor(source); return { sourceId: source.sourceId, valid: true }; }
    catch (error) { return { sourceId: source.sourceId, valid: false, error: error.message }; }
  });
}

module.exports = { SOURCE_REGISTRY, sourceRegistry, validateRegistry };
