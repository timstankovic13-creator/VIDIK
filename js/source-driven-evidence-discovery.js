'use strict';

const { retrieve, parsePayload, sha256 } = require('./data-acquisition');
const { getRuntimeSourceRegistry } = require('./source-registry');
const EVIDENCE_SOURCE_IDS = new Set(['openaire-graph', 'core-works', 'crossref-works', 'openalex-works', 'pubmed-eutils', 'europe-pmc', 'campbell-evidence', 'civic-experiment-registry']);
// This is the allow-list of supported evidence providers. Selection below applies
// credential and commercial-use gates before any provider is scheduled.
const DEFAULT_EVIDENCE_SOURCE_IDS = new Set(EVIDENCE_SOURCE_IDS);
const EVIDENCE_SOURCE_FAMILIES = Object.freeze({
  'openalex-works': 'open-literature-index',
  'openaire-graph': 'open-literature-index',
  'core-works': 'core-research-aggregator',
  'pubmed-eutils': 'biomedical-index',
  'europe-pmc': 'biomedical-index',
  'campbell-evidence': 'systematic-review-repository',
  // Curated civic registry entries can overlap primary studies in other indexes.
  // They are useful discovery leads but do not count as an independent source family.
  'civic-experiment-registry': 'curated-civic-experiment-registry',
  'crossref-works': 'bibliographic-metadata-index'
});
// Crossref is useful for DOI/metadata recall but is not an independent research
// evidence source. It must never satisfy the independent-source threshold.
const EVIDENCE_INDEPENDENT_SOURCE_IDS = new Set(['openaire-graph', 'core-works', 'openalex-works', 'pubmed-eutils', 'europe-pmc', 'campbell-evidence']);
const EVIDENCE_CAUSAL_SOURCE_IDS = new Set(['core-works', 'openalex-works', 'pubmed-eutils']);
const EVIDENCE_SEARCH_MAX_QUERIES_PER_SOURCE = 10;
const EVIDENCE_CROSSREF_MAX_QUERIES_PER_SOURCE = 1;
const CIVIC_EXPERIMENT_REGISTRY_CACHE_TTL_MS = 55 * 60 * 1000;
const civicExperimentRegistrySnapshotCache = new WeakMap();

// One candidate-matched lead is enough from each provider. Evidence sufficiency
// depends on independent provider families, not multiple near-duplicate leads from
// the same index; continuing after the first match burns provider budget without
// increasing source independence.
const EVIDENCE_SEARCH_STOP_AFTER_CANDIDATE_LEADS = 1;

// Retry only transient upstream failures. Exhausted failures remain visible in
// source diagnostics; sufficiency is based on the minimum independent evidence
// threshold, not on every optional provider being available.
const DEFAULT_EVIDENCE_RETRY_ATTEMPTS = 2;
const DEFAULT_EVIDENCE_RETRY_BASE_DELAY_MS = 250;
function isRetryableEvidenceError(error) {
  const message = String(error?.message || '');
  const providerReason = String(error?.providerReason || '');
  if (message === 'provider-circuit-open') return false;
  const quotaExhausted = /(?:(?:daily|monthly).{0,40})?(?:quota|budget).{0,40}(?:exhausted|exceeded)|(?:exhausted|exceeded).{0,40}(?:quota|budget)|insufficient budget|\$0\s+remaining|only have\s+\$0/i.test(providerReason);
  if (quotaExhausted) return false;
  if (Number.isFinite(error?.retryAfterMs) && error.retryAfterMs > 30000) return false;
  const status = Number(error?.status || message.match(/^upstream-http:(\d{3})$/)?.[1] || 0);
  return [408, 425, 429, 500, 502, 503, 504].includes(status) ||
    message === 'upstream-request-timeout' ||
    ['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNREFUSED'].includes(error?.cause?.code);
}
async function retrieveEvidenceWithRetry(source, {
  retryAttempts = DEFAULT_EVIDENCE_RETRY_ATTEMPTS,
  retryBaseDelayMs = DEFAULT_EVIDENCE_RETRY_BASE_DELAY_MS,
  retryOnRateLimit = true,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  ...retrieveOptions
} = {}) {
  if (!Number.isInteger(retryAttempts) || retryAttempts < 0 || retryAttempts > 4) {
    throw new Error('evidence-retry-attempts-invalid');
  }
  if (!Number.isFinite(retryBaseDelayMs) || retryBaseDelayMs < 0 || retryBaseDelayMs > 5000) {
    throw new Error('evidence-retry-delay-invalid');
  }
  const signal = retrieveOptions.signal;
  const startedAt = Date.now();
  const attemptDurationsMs = [];
  const attemptErrors = [];
  let providerCooldownRetries = 0;
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw signal.reason || new Error('evidence-discovery-aborted');
    const attemptStartedAt = Date.now();
    try {
      const snapshot = await retrieve({ ...source }, retrieveOptions);
      const providerAttemptDurationsMs = [...attemptDurationsMs, Math.max(0, Date.now() - attemptStartedAt)];
      return {
        ...snapshot,
        retrieval: {
          ...snapshot.retrieval,
          providerRetryCount: attempt,
          providerAttemptDurationsMs,
          providerAttemptErrors: [...attemptErrors],
          providerTotalAttemptDurationMs: Math.max(0, Date.now() - startedAt)
        }
      };
    } catch (error) {
      attemptDurationsMs.push(Math.max(0, Date.now() - attemptStartedAt));
      attemptErrors.push({ reason: String(error?.message || 'unknown-error'), status: Number.isFinite(error?.status) ? error.status : null, retryAfterMs: Number.isFinite(error?.retryAfterMs) ? error.retryAfterMs : null });
      if (signal?.aborted) throw signal.reason || new Error('evidence-discovery-aborted');
      const cooldownActive = String(error?.message || '') === 'provider-cooldown-active';
      if (attempt >= retryAttempts || !isRetryableEvidenceError(error) || (!retryOnRateLimit && Number(error?.status || String(error?.message || '').match(/^upstream-http:(\\d{3})$/)?.[1] || 0) === 429) || (cooldownActive && providerCooldownRetries >= 1)) {
        error.providerRetryCount = attempt;
        error.providerAttemptDurationsMs = [...attemptDurationsMs];
        error.providerAttemptErrors = [...attemptErrors];
        error.providerTotalAttemptDurationMs = Math.max(0, Date.now() - startedAt);
        throw error;
      }
      if (cooldownActive) providerCooldownRetries += 1;
      const status = Number(error?.status || String(error?.message || '').match(/^upstream-http:(\d{3})$/)?.[1] || 0);
      const fallbackDelay = status === 429 ? Math.max(retryBaseDelayMs, 1000 * (2 ** attempt)) : retryBaseDelayMs * (2 ** attempt);
      if (Number.isFinite(error?.retryAfterMs) && error.retryAfterMs > 30000) {
        error.providerRetryCount = attempt;
        error.providerAttemptDurationsMs = [...attemptDurationsMs];
        error.providerAttemptErrors = [...attemptErrors];
        error.providerTotalAttemptDurationMs = Math.max(0, Date.now() - startedAt);
        throw error;
      }
      const delay = Number.isFinite(error?.retryAfterMs) ? error.retryAfterMs : fallbackDelay;
      await sleep(delay);
      if (signal?.aborted) throw signal.reason || new Error('evidence-discovery-aborted');
    }
  }
}
const EVIDENCE_FAMILY_TERMS = Object.freeze({
  'public-safety':['violence interruption','focused deterrence','hot spot policing','community violence intervention','violence prevention','street outreach','firearm violence prevention'],
  housing:['housing first','rapid rehousing','supportive housing','rental assistance','eviction prevention','housing outcomes'],
  'health-service':['community paramedicine','mobile crisis response','care navigation','community health worker','mobile clinic','overdose prevention'],
  'food-access':['food voucher','community food hub','mobile market','community kitchen','school meal program'],
  'climate-resilience':['cooling centre','clean air shelter','home cooling','smoke filtration','flood mitigation'],
  'mobility-safety':['bus priority','protected bike lane','pedestrian crossing','traffic calming','signal timing','road diet'],
  employment:['job placement','career pathway','skills training','apprenticeship','reskilling','wage subsidy'],
  'economic-support':['small business grant','working capital support','business advisory service','utility assistance','cash transfer'],
  infrastructure:['preventive maintenance','asset management','capacity expansion','retrofit'],
  'digital-access':['broadband subsidy','broadband voucher','internet access support','device lending','digital literacy'],
  regulatory:['permit modernization','digital permitting','inspection reform','licensing reform'],
  accessibility:['accessible design','assistive technology','accommodation program','inclusive service design'],
  cybersecurity:['zero trust','multi factor authentication','endpoint detection','security awareness training','backup and recovery','incident response'],
  'public-service':['library service redesign','extended library hours','mobile library','queue management','appointment scheduling','service capacity expansion','digital service access'],
  environmental:['noise mitigation','noise barrier','quiet pavement','water treatment','source water protection','air pollution control','waste reduction'],
  energy:['home energy assistance','energy bill assistance','utility bill assistance','weatherization assistance','energy efficiency retrofit'],
  education:['school meal program','after-school program','student support','early childhood education','tutoring'],
  infrastructure:['preventive maintenance','asset management','capacity expansion','retrofit','emergency response coordination','incident command','business continuity response']
});
function selectDefaultEvidenceSources(candidate, problem) {
  const families = Array.isArray(candidate?.interventionFamily) ? candidate.interventionFamily : [];
  const text = String(problem || '').toLowerCase();
  const biomedicalNeed = families.some(family =>
    ['health-service', 'accessibility', 'public-safety'].includes(family)
  ) || /health|healthcare|medical|patient|disability|accessible|accessibility|overdose|opioid|mental health|clinical|violent crime|violence|crime prevention|crime reduction|public safety/.test(text);
  const openAireConfigured = Boolean(process.env.OPENAIRE_API_TOKEN || (process.env.OPENAIRE_CLIENT_ID && process.env.OPENAIRE_CLIENT_SECRET));
  const coreApproved = Boolean(process.env.CORE_API_KEY && process.env.CORE_COMMERCIAL_USE_APPROVED === 'true');
  const priority = new Map([
    ['openaire-graph', 0], ['core-works', 1], ['campbell-evidence', 2], ['pubmed-eutils', 3],
    ['europe-pmc', 4], ['civic-experiment-registry', 5], ['crossref-works', 6], ['openalex-works', 7]
  ]);
  return getRuntimeSourceRegistry()
    .filter(source => source.enabled !== false && DEFAULT_EVIDENCE_SOURCE_IDS.has(source.sourceId))
    .filter(source => source.sourceId !== 'openaire-graph' || openAireConfigured)
    .filter(source => source.sourceId !== 'core-works' || coreApproved)
    .filter(source => biomedicalNeed || !['pubmed-eutils', 'europe-pmc'].includes(source.sourceId))
    .map(source => source.sourceId === 'openaire-graph' && openAireConfigured
      ? { ...source, requestIntervalMs: 1000 }
      : source)
    .sort((a, b) => (priority.get(a.sourceId) ?? 99) - (priority.get(b.sourceId) ?? 99));
}
function queryFor(candidate, problem) {
  const name = String(candidate?.name || '').trim();
  const families = Array.isArray(candidate?.interventionFamily) ? candidate.interventionFamily : [];
  const familyTerms = [...new Set(families.flatMap(family => EVIDENCE_FAMILY_TERMS[family] || []))].slice(0, 4);
  return `${problem} ${name} ${familyTerms.join(' ')}`.replace(/\s+/g, ' ').slice(0, 500);
}
function buildPubmedSummaryUrl(source, ids) { if (!source || source.sourceId !== 'pubmed-eutils' || !ids.length) throw new Error('pubmed-summary-input-required'); const url = new URL('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi'); url.searchParams.set('db','pubmed'); url.searchParams.set('id',ids.join(',')); url.searchParams.set('retmode','json'); return url.toString(); }
function buildPubmedAbstractUrl(source, ids) { if (!source || source.sourceId !== 'pubmed-eutils' || !ids.length) throw new Error('pubmed-abstract-input-required'); const url = new URL('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi'); url.searchParams.set('db','pubmed'); url.searchParams.set('id',ids.join(',')); url.searchParams.set('retmode','xml'); return url.toString(); }
function decodeXml(value) { return String(value || '').replace(/<[^>]+>/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'\"').replace(/&#39;/g,"'").replace(/&#x27;/g,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(Number(n))).replace(/\s+/g,' ').trim(); }
function extractPubmedAbstracts(xml) {
  const text = String(xml || ''); const out = {};
  for (const article of text.matchAll(/<PubmedArticle>([\s\S]*?)<\/PubmedArticle>/g)) {
    const block = article[1]; const id = block.match(/<PMID[^>]*>([^<]+)<\/PMID>/)?.[1]?.trim();
    if (!id) continue;
    const parts = [...block.matchAll(/<AbstractText(?: [^>]*)?>([\s\S]*?)<\/AbstractText>/g)].map(m=>decodeXml(m[1])).filter(Boolean);
    if (parts.length) out[id] = parts.join(' ');
  }
  return out;
}
function buildEvidenceSearchUrl(source, query) {
  if (!source || !EVIDENCE_SOURCE_IDS.has(source.sourceId)) throw new Error('unsupported-evidence-source');
  const url = new URL(source.url);
  if (source.sourceId === 'crossref-works' && process.env.CROSSREF_MAILTO) url.searchParams.set('mailto', process.env.CROSSREF_MAILTO);
  if (source.sourceId === 'pubmed-eutils') {
    url.searchParams.set('term', query);
    url.searchParams.set('retmode', 'json');
  } else if (source.sourceId === 'crossref-works') {
    url.searchParams.set('query.bibliographic', query);
    url.searchParams.set('rows', '20');
    url.searchParams.set('select', 'DOI,title,abstract,type,published,URL');
  } else if (source.sourceId === 'europe-pmc') {
    url.searchParams.set('query', query);
    url.searchParams.set('format', 'json');
    url.searchParams.set('resultType', 'core');
    url.searchParams.set('pageSize', '20');
  } else if (source.sourceId === 'openaire-graph') {
    url.searchParams.set('search', query);
    url.searchParams.set('page_size', '20');
    url.searchParams.set('select', 'id,mainTitle,descriptions,publicationDate');
  } else if (source.sourceId === 'core-works') {
    url.searchParams.set('q', query);
    url.searchParams.set('limit', '20');
    url.searchParams.set('offset', '0');
  } else if (source.sourceId === 'campbell-evidence') {
    url.searchParams.set('s', query);
  } else if (source.sourceId === 'civic-experiment-registry') {
    // Static, versioned JSON catalogue; filter its structured records locally.
  } else url.searchParams.set('search', query);
  return url.toString();
}
function canonicalEvidenceSource(source) { return getRuntimeSourceRegistry().find(candidate => candidate.sourceId === source?.sourceId) || null; }
function sourceIsAuthoritative(source) {
  const canonical = canonicalEvidenceSource(source);
  if (!canonical || canonical.enabled === false || !EVIDENCE_SOURCE_IDS.has(canonical.sourceId)) return false;
  // Authority follows the canonical registry. A caller-supplied jurisdiction may
  // refine the request, but it cannot relabel the registered source.
  if (source?.jurisdiction && canonical.jurisdiction !== 'international' && source.jurisdiction !== canonical.jurisdiction) return false;
  return canonical.domain === 'causal-evidence' &&
    (canonical.jurisdiction === 'international' || canonical.sourceId === 'pubmed-eutils');
}
function evidenceConceptTokens(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/)
    .filter(token => token.length > 3 && !new Set(['reduce','increase','improve','prevent','study','evaluate','intervention','interventions','program','programme','service','ways','effective']).has(token))
    .map(token => token.replace(/ies$/,'y').replace(/s$/,''));
}
function normalizeEvidenceText(value) {
  return String(value || '').toLowerCase()
    .replace(/\bcentres\b/g, 'centers')
    .replace(/\bprogrammes\b/g, 'programs')
    .replace(/\bprograms\b/g, 'program')
    .replace(/[-_/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function evidenceLeadRelevance(title, candidate, problem) {
  const haystack = normalizeEvidenceText(title);
  const candidateName = normalizeEvidenceText(candidate?.name);
  const families = Array.isArray(candidate?.interventionFamily) ? candidate.interventionFamily : [];
  const candidateTokens = evidenceConceptTokens(candidate?.name).map(token => token.replace(/^centre$/, 'center'));
  const discoveryText = normalizeEvidenceText(candidate?.discoveryText);
  const discoveryTokens = evidenceConceptTokens(candidate?.discoveryText).map(token => token.replace(/^centre$/, 'center'));
  const discoveryPhrases = [candidate?.name, candidate?.discoveryText].filter(Boolean)
    .map(value => normalizeEvidenceText(value))
    .filter(phrase => phrase.length >= 8);
  const exactNameHit = candidateName.length >= 8 && haystack.includes(candidateName);
  // Many intervention candidates have administrative suffixes (Program, Initiative,
  // Service) that do not appear in research titles. Match the remaining distinctive
  // proper-name phrase as an identity anchor, while family-only mechanism terms remain
  // insufficient for candidates whose names do not contain that phrase.
  const candidateIdentityWords = candidateName.split(' ').filter(word =>
    !['program','programme','initiative','service','model','approach','strategy','project'].includes(word)
  );
  const candidateIdentityPhrase = candidateIdentityWords.join(' ').trim();
  const identityPhraseHit = candidateIdentityWords.length >= 2 && candidateIdentityPhrase.length >= 12 && haystack.includes(candidateIdentityPhrase);
  const discoveryIdentityPhrases = [candidate?.name, candidate?.discoveryText]
    .filter(Boolean)
    .flatMap(value => normalizeEvidenceText(value).split(/\b(?:and|or|with|including)\b|[,;:]/))
    .map(phrase => phrase.trim())
    .filter(phrase => phrase.length >= 12);
  const operationalPhraseHit = discoveryPhrases.some(phrase => haystack.includes(phrase)) ||
    discoveryIdentityPhrases.some(phrase => haystack.includes(phrase));
  const candidateHits = candidateTokens.filter(token => haystack.includes(token)).length;
  const familyTokens = new Set(families.flatMap(family =>
    (EVIDENCE_FAMILY_TERMS[family] || []).flatMap(term => evidenceConceptTokens(term))
  ));
  // Generic words that define the intervention family are not candidate-specific
  // identifiers. Require overlap with a candidate's distinguishing name tokens
  // before promoting family-level literature to candidate-match.
  const distinguishingTokens = candidateTokens.filter(token =>
    token.length >= 5 &&
    !['additional','support','service','capacity','program'].includes(token) &&
    !familyTokens.has(token)
  );
  const distinguishingHits = distinguishingTokens.filter(token => haystack.includes(token)).length;
  const candidateFamilyHit = families.some(family => (EVIDENCE_FAMILY_TERMS[family] || []).some(term => {
    const normalizedTerm = normalizeEvidenceText(term);
    return normalizedTerm.length >= 8 && haystack.includes(normalizedTerm);
  }));
  const discoveryHits = discoveryTokens.filter(token => haystack.includes(token)).length;
  const discoveryAnchorHit = discoveryText.length >= 8 && discoveryHits >= 2 &&
    discoveryTokens.some(token => token.length >= 6 && !familyTokens.has(token) && haystack.includes(token));
  if (exactNameHit || identityPhraseHit || operationalPhraseHit || distinguishingHits >= 2 || discoveryAnchorHit) return 'candidate-match';
  const problemText = normalizeEvidenceText(problem);
  const problemTokens = evidenceConceptTokens(problem);
  const problemHits = problemTokens.filter(token => haystack.includes(token)).length;
  const problemPhraseHit = problemText.length >= 8 && haystack.includes(problemText);
  const familyPhraseHit = families.some(family => (EVIDENCE_FAMILY_TERMS[family] || []).some(term => {
    const normalizedTerm = normalizeEvidenceText(term);
    if (haystack.includes(normalizedTerm)) return true;
    const termTokens = evidenceConceptTokens(normalizedTerm);
    return termTokens.length >= 2 && termTokens.every(token => haystack.includes(token));
  }));
  if (familyPhraseHit) return 'family-match';
  if (problemPhraseHit || problemHits >= Math.min(2, Math.max(1, problemTokens.length))) return 'problem-match';
  return null;
}
function evidenceLeadRelevant(title, candidate, problem) { return Boolean(evidenceLeadRelevance(title, candidate, problem)); }
function openAlexAbstractText(row) {
  const inverted = row?.abstract_inverted_index;
  if (!inverted || typeof inverted !== 'object') return '';
  const terms = [];
  for (const [word, positions] of Object.entries(inverted)) {
    for (const position of Array.isArray(positions) ? positions : []) {
      if (Number.isInteger(position)) terms.push([position, word]);
    }
  }
  return terms.sort((a, b) => a[0] - b[0]).map(([, word]) => word).join(' ').trim();
}
function decodeEvidenceHtml(value) {
  return String(value || '').replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim();
}
function extractCampbellEvidenceLeads(html, source, candidate, problem) {
  const text = String(html || '');
  const rows = [];
  const seen = new Set();
  const anchorPattern = /<a\b[^>]*href=["']([^"']*\/review\/[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of text.matchAll(anchorPattern)) {
    const href = match[1].replace(/&amp;/g, '&');
    const title = decodeEvidenceHtml(match[2]);
    if (!title || title.length < 12 || seen.has(href)) continue;
    seen.add(href);
    // Match only the review's own title. Adjacent result cards must never lend
    // their text to this record and create a false candidate match.
    const relevanceStatus = evidenceLeadRelevance(title, candidate, problem);
    if (!relevanceStatus) continue;
    const url = new URL(href, source.url).toString();
    rows.push({
      id: `evidence:${source.sourceId}:${url}`,
      candidateId: candidate.id, problem, sourceId: source.sourceId,
      sourceFamily: EVIDENCE_SOURCE_FAMILIES[source.sourceId],
      sourceRole: 'systematic-review-repository',
      sourceType: 'independent-systematic-review-synthesis',
      title, evidenceStatus: 'potential', evidenceLeadOnly: true, causalEffectImported: false,
      relevanceStatus,
      provenance: { sourceId: source.sourceId, jurisdiction: source.jurisdiction, externalId: url, url, contentBasis: 'title-only', license: source.license || null }
    });
  }
  return rows.slice(0, 20);
}
function extractCivicExperimentRegistryLeads(payload, source, candidate, problem) {
  const rows = Array.isArray(payload?.data) ? payload.data
    : Array.isArray(payload?.data?.experiments) ? payload.data.experiments
    : Array.isArray(payload?.data?.records) ? payload.data.records
    : Array.isArray(payload?.experiments) ? payload.experiments
    : Array.isArray(payload?.records) ? payload.records
    : Array.isArray(payload?.results) ? payload.results : [];
  const leads = [];
  const seen = new Set();
  for (const row of rows.slice(0, 1000)) {
    const title = String(row?.title || '').trim();
    const id = String(row?.id || '').trim();
    if (!title || !id || seen.has(id)) continue;
    seen.add(id);
    const question = String(row.question || '').trim();
    const intervention = String(row.intervention || '').trim();
    const summary = String(row.summary || '').trim();
    const policyArea = String(row.policyArea || '').trim();
    const mechanism = String(row.mechanism || '').trim();
    const primaryOutcome = String(row.primaryOutcome || '').trim();
    const searchable = [title, question, intervention, summary, policyArea, mechanism, primaryOutcome].filter(Boolean).join(' ');
    // This curated catalogue is broad and its records frequently share generic
    // policy/problem vocabulary with unrelated candidates. Unlike literature
    // indexes, it is accepted only when the record directly identifies the
    // candidate intervention; problem- or family-only matches are not leads.
    // Do not let broad problem/question/summary vocabulary turn an unrelated
    // experiment into a candidate match. A registry lead must identify the
    // intervention in its own title or intervention description.
    const candidateName = normalizeEvidenceText(candidate?.name);
    const identityRecordText = normalizeEvidenceText([title, intervention].filter(Boolean).join(' '));
    const exactCandidatePhrase = candidateName.length >= 8 && identityRecordText.includes(candidateName);
    // Use a dedicated identity tokenizer here: the general literature tokenizer
    // intentionally removes words such as "intervention", but that word is part of
    // the named identity in records like "Community Violence Intervention". Removing
    // it made the exact registry candidate impossible to match after the precision fix.
    const identityAliases = {
      interruption: 'intervention', interruptions: 'intervention',
      interventions: 'intervention', programmes: 'program', programs: 'program'
    };
    const genericIdentityTokens = new Set([
      'additional','support','service','capacity','program','initiative','approach',
      'strategy','project','community','local','public','city','pilot','model'
    ]);
    const identityTokensFor = value => normalizeEvidenceText(value)
      .split(/[^a-z0-9]+/)
      .filter(token => token.length >= 5)
      .map(token => identityAliases[token] || token)
      .filter(token => !genericIdentityTokens.has(token));
    const recordTokens = new Set(identityTokensFor(identityRecordText));
    const identityTokens = identityTokensFor([candidate?.name, candidate?.discoveryText].filter(Boolean).join(' '));
    const identityHits = identityTokens.filter(token => recordTokens.has(token));
    const directCandidateMatch = exactCandidatePhrase ||
      (identityHits.length >= 2 && identityHits.some(token => token.length >= 9));
    const relevanceStatus = directCandidateMatch ? 'candidate-match' : null;
    if (!relevanceStatus) continue;
    const registryUrl = 'https://www.experimentsociety.org/registry/' + encodeURIComponent(id);
    const reportUrl = typeof row.reportUrl === 'string' && /^https:\/\//i.test(row.reportUrl) ? row.reportUrl : null;
    leads.push({
      id: 'evidence:civic-experiment-registry:' + id,
      candidateId: candidate.id, problem, sourceId: source.sourceId,
      sourceFamily: EVIDENCE_SOURCE_FAMILIES[source.sourceId],
      sourceRole: 'curated-civic-experiment-discovery',
      sourceType: 'civic-policy-experiment-registry',
      title, evidenceStatus: 'potential', evidenceLeadOnly: true, causalEffectImported: false,
      relevanceStatus,
      sourceReportedResult: String(row.result || '').trim() || null,
      sourceReportedEffectEstimate: String(row.effectEstimate || '').trim() || null,
      sourceReportedAssignmentMethod: String(row.assignmentMethod || '').trim() || null,
      interventionDescription: intervention || null,
      primaryOutcome: String(row.primaryOutcome || '').trim() || null,
      institution: String(row.institution || '').trim() || null,
      location: String(row.location || '').trim() || null,
      year: Number.isInteger(row.year) ? row.year : null,
      replicationStatus: String(row.replicationStatus || '').trim() || null,
      provenance: {
        sourceId: source.sourceId, jurisdiction: source.jurisdiction, externalId: id,
        url: registryUrl, reportUrl, contentBasis: 'structured-registry-record',
        license: source.license || null, attribution: source.attribution || null
      }
    });
  }
  return leads.slice(0, 20);
}
function extractEvidenceLeads(payload, source, candidate, problem) {
  if (source.sourceId === 'campbell-evidence') return extractCampbellEvidenceLeads(payload?.format === 'text/html' ? payload.value : payload, source, candidate, problem);
  if (source.sourceId === 'civic-experiment-registry') return extractCivicExperimentRegistryLeads(payload, source, candidate, problem);
  if (source.sourceId === 'europe-pmc') {
    const rows = Array.isArray(payload?.resultList?.result) ? payload.resultList.result : [];
    return rows.slice(0, 20).map(row => {
      const title = String(row.title || '').trim();
      const abstract = String(row.abstractText || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const searchable = `${title} ${abstract}`.trim();
      const relevanceStatus = evidenceLeadRelevance(searchable, candidate, problem);
      const externalId = row.doi || row.pmid || row.id || null;
      return {
        id: `evidence:${source.sourceId}:${externalId || title}`,
        candidateId: candidate.id, problem, sourceId: source.sourceId,
        sourceFamily: EVIDENCE_SOURCE_FAMILIES[source.sourceId],
        sourceRole: 'supporting-literature-index',
        sourceType: 'biomedical-literature-aggregator',
        title, evidenceStatus: 'potential', evidenceLeadOnly: true, causalEffectImported: false,
        relevanceStatus,
        provenance: { sourceId: source.sourceId, jurisdiction: source.jurisdiction, externalId, doi: row.doi || null, pmid: row.pmid || null, contentBasis: abstract ? 'title-and-abstract' : 'title-only', recordSource: row.source || null }
      };
    }).filter(row => row.title && Boolean(row.relevanceStatus));
  }
  if (source.sourceId === 'openaire-graph') {
    const rows = Array.isArray(payload?.results) ? payload.results
      : Array.isArray(payload?.result?.results) ? payload.result.results
      : Array.isArray(payload?.resultList?.result) ? payload.resultList.result
      : [];
    return rows.slice(0, 20).map(row => {
      const titleValue = row.mainTitle || row.title || row.metadata?.title || '';
      const title = String(Array.isArray(titleValue) ? (titleValue[0]?.value || titleValue[0] || '') : (titleValue?.value || titleValue)).trim();
      const descriptions = Array.isArray(row.descriptions) ? row.descriptions.map(item => typeof item === 'string' ? item : item?.description || item?.value || '').filter(Boolean).join(' ') : '';
      const abstract = String(descriptions || row.description || row.abstract || row.metadata?.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const searchable = `${title} ${abstract}`.trim();
      const pids = Array.isArray(row.pids) ? row.pids : [];
      const doi = row.doi || row.ids?.doi || pids.find(pid => String(pid.scheme || '').toLowerCase() === 'doi')?.value || null;
      const externalId = doi || row.id || row.openaireId || null;
      const relevanceStatus = evidenceLeadRelevance(searchable, candidate, problem);
      return {
        id: `evidence:${source.sourceId}:${externalId || title}`,
        candidateId: candidate.id, problem, sourceId: source.sourceId,
        sourceFamily: EVIDENCE_SOURCE_FAMILIES[source.sourceId],
        sourceRole: 'supporting-literature-index',
        sourceType: 'open-literature-aggregator',
        title, evidenceStatus: 'potential', evidenceLeadOnly: true, causalEffectImported: false,
        relevanceStatus,
        provenance: { sourceId: source.sourceId, jurisdiction: source.jurisdiction, externalId, doi, contentBasis: abstract ? 'title-and-abstract' : 'title-only' }
      };
    }).filter(row => row.title && Boolean(row.relevanceStatus));
  }
  if (source.sourceId === 'crossref-works') {
    const rows = Array.isArray(payload?.message?.items) ? payload.message.items : [];
    return rows.slice(0, 20).map(row => {
      const title = Array.isArray(row.title) ? String(row.title[0] || '').trim() : String(row.title || '').trim();
      const abstract = String(row.abstract || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const searchable = `${title} ${abstract}`.trim();
      const relevanceStatus = evidenceLeadRelevance(searchable, candidate, problem);
      return {
        id: `evidence:${source.sourceId}:${row.DOI || row.URL || title}`,
        candidateId: candidate.id, problem, sourceId: source.sourceId,
        sourceFamily: EVIDENCE_SOURCE_FAMILIES[source.sourceId],
        sourceRole: 'supporting-literature-index',
        sourceType: 'independent-literature-index',
        title, evidenceStatus: 'potential', evidenceLeadOnly: true, causalEffectImported: false,
        relevanceStatus,
        provenance: { sourceId: source.sourceId, jurisdiction: source.jurisdiction, externalId: row.DOI || row.URL || null, doi: row.DOI || null, contentBasis: abstract ? 'title-and-abstract' : 'title-only' }
      };
    }).filter(row => row.title && Boolean(row.relevanceStatus));
  }
  if (source.sourceId === 'core-works') {
    const rows = Array.isArray(payload?.results) ? payload.results : [];
    return rows.slice(0, 20).map(row => {
      const title = String(row.title || '').trim();
      const abstract = String(row.abstract || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const searchable = `${title} ${abstract}`.trim();
      const relevanceStatus = evidenceLeadRelevance(searchable, candidate, problem);
      const externalId = row.doi || row.id || null;
      return {
        id: `evidence:${source.sourceId}:${externalId || title}`,
        candidateId: candidate.id, problem, sourceId: source.sourceId,
        sourceFamily: EVIDENCE_SOURCE_FAMILIES[source.sourceId],
        sourceRole: 'causal-research-index', sourceType: 'open-access-research-aggregator',
        title, evidenceStatus: 'potential', evidenceLeadOnly: true, causalEffectImported: false,
        relevanceStatus,
        provenance: { sourceId: source.sourceId, jurisdiction: source.jurisdiction, externalId, doi: row.doi || null, contentBasis: abstract ? 'title-and-abstract' : 'title-only' }
      };
    }).filter(row => row.title && Boolean(row.relevanceStatus));
  }
  if (source.sourceId === 'openalex-works') {
    const rows = Array.isArray(payload?.results) ? payload.results : [];
    return rows.slice(0, 20).map(row => { const title = String(row.display_name || row.title || '').trim(); const abstract = openAlexAbstractText(row); const searchable = `${title} ${abstract}`.trim(); const relevanceStatus = evidenceLeadRelevance(searchable, candidate, problem); return { id: `evidence:${source.sourceId}:${row.id || row.doi || row.display_name || row.title}`, candidateId: candidate.id, problem, sourceId: source.sourceId, sourceFamily: EVIDENCE_SOURCE_FAMILIES[source.sourceId], sourceRole: 'causal-research-index', sourceFamily: EVIDENCE_SOURCE_FAMILIES[source.sourceId], sourceRole: 'causal-research-index', sourceType: 'independent-causal-research', title, evidenceStatus: 'potential', evidenceLeadOnly: true, causalEffectImported: false, relevanceStatus, provenance: { sourceId: source.sourceId, jurisdiction: source.jurisdiction, externalId: row.doi || row.id || null, doi: row.doi || null, contentBasis: abstract ? 'title-and-abstract' : 'title-only' } }; }).filter(row => row.title && Boolean(row.relevanceStatus));
  }
  const ids = Array.isArray(payload?.esearchresult?.idlist) ? payload.esearchresult.idlist : [];
  const summaries = payload?._vidikSummaries || {}; const abstracts = payload?._vidikAbstracts || {};
  return ids.slice(0, 20).map(id => {
    const summary = summaries[id] || {}; const title = String(summary.title || '').trim(); const abstract = String(abstracts[id] || '').trim(); const searchable = `${title} ${abstract}`.trim();
    if (!title || !evidenceLeadRelevant(searchable,candidate,problem)) return null;
    return { id: `evidence:${source.sourceId}:${id}`, candidateId: candidate.id, problem, sourceId: source.sourceId, sourceFamily: EVIDENCE_SOURCE_FAMILIES[source.sourceId], sourceRole: 'causal-research-index', sourceType: 'independent-causal-research', title, evidenceStatus: 'potential', evidenceLeadOnly: true, causalEffectImported: false, relevanceStatus: evidenceLeadRelevance(searchable, candidate, problem), provenance: { sourceId: source.sourceId, jurisdiction: source.jurisdiction, externalId: id, pmid: id, contentBasis: abstract ? 'title-and-abstract' : 'title-only' } };
  }).filter(Boolean);
}
function sanitizeEvidenceLead(lead) { const safe = { ...lead }; for (const key of ['effect','causalEffect','estimatedImpact','effectSize','recommendationEligible','recommendation','productionEffect']) delete safe[key]; safe.evidenceLeadOnly = true; safe.causalEffectImported = false; return safe; }
function evidenceLeadIdentityKeys(lead) {
  const provenance = lead?.provenance || {};
  const externalId = String(provenance.externalId || '').trim();
  const doiValue = String(provenance.doi || externalId).trim();
  const doi = doiValue.match(/10\.\d{4,9}\/.+/i)?.[0] || doiValue.match(/doi\.org\/(10\.\d{4,9}\/.+)/i)?.[1] || null;
  const keys = [];
  if (doi) keys.push('doi:' + doi.toLowerCase().replace(/[.,;]+$/, ''));
  const reportUrl = String(provenance.reportUrl || '').trim();
  if (reportUrl) {
    try {
      const parsed = new URL(reportUrl);
      if (parsed.protocol === 'https:') keys.push('url:' + parsed.origin.toLowerCase() + parsed.pathname.replace(/\/$/, '').toLowerCase());
    } catch { /* Invalid report links remain provenance text, never identity keys. */ }
  }
  const pmid = provenance.pmid || (lead?.sourceId === 'pubmed-eutils' ? externalId : null);
  if (pmid) keys.push('pmid:' + String(pmid).toLowerCase());
  const normalizedTitle = normalizeEvidenceText(lead?.title).replace(/[^a-z0-9]/g, '');
  // Some repositories omit DOIs or expose different identifiers for the same work.
  // Exact normalized-title identity is a conservative cross-index duplicate guard.
  if (normalizedTitle.length >= 20) keys.push('title:' + normalizedTitle);
  if (!keys.length && lead?.id) keys.push(String(lead.id).toLowerCase());
  return [...new Set(keys)];
}
function deduplicateEvidenceLeads(leads = []) {
  const seen = new Map();
  for (const lead of leads) {
    const safe = sanitizeEvidenceLead(lead);
    const keys = evidenceLeadIdentityKeys(safe);
    if (!keys.length) continue;
    const existing = keys.map(key => seen.get(key)).find(Boolean);
    if (!existing) {
      const sourceIds = [...new Set(safe.sourceIds || [safe.sourceId])];
      const sourceProvenance = Array.isArray(safe.sourceProvenance) ? safe.sourceProvenance : [{ sourceId: safe.sourceId, provenance: safe.provenance || null }];
      const record = { ...safe, sourceIds, sourceProvenance };
      for (const key of keys) seen.set(key, record);
    } else {
      const incomingSourceIds = safe.sourceIds || [safe.sourceId];
      existing.sourceIds = [...new Set([...existing.sourceIds, ...incomingSourceIds])];
      const incomingProvenance = Array.isArray(safe.sourceProvenance) ? safe.sourceProvenance : [{ sourceId: safe.sourceId, provenance: safe.provenance || null }];
      for (const item of incomingProvenance) if (!existing.sourceProvenance.some(existingItem => existingItem.sourceId === item.sourceId)) existing.sourceProvenance.push(item);
      if ((!existing.provenance?.contentBasis || existing.provenance.contentBasis === 'title-only') && safe.provenance?.contentBasis === 'title-and-abstract') existing.provenance = safe.provenance;
      for (const key of keys) seen.set(key, existing);
    }
  }
  return [...new Set(seen.values())];
}
function assessEvidenceSufficiency({ sourceSearches = [], evidenceLeads = [], requiredEvidence = ['causal','implementation','cost','equity'] } = {}) {
  const usable = sourceSearches.filter(search => search.status !== 'search-failed'); const failed = sourceSearches.filter(search => search.status === 'search-failed'); const uniqueLeads = deduplicateEvidenceLeads(evidenceLeads);
  const relevantLeads = uniqueLeads.filter(lead => lead.relevanceStatus === 'candidate-match' || lead.relevanceStatus === 'verified');
  const contributingSourceIds = lead => lead.sourceIds || [lead.sourceId];
  // Count distinct deduplicated research records, not provider appearances. The
  // same DOI returned by CORE and OpenAlex is one study, not two independent studies.
  const independentLeads = relevantLeads.filter(lead => contributingSourceIds(lead).some(sourceId => EVIDENCE_INDEPENDENT_SOURCE_IDS.has(sourceId)));
  const independentSourceCount = independentLeads.length;
  const independentSourceFamilyCount = new Set(independentLeads.flatMap(lead => contributingSourceIds(lead)
    .filter(sourceId => EVIDENCE_INDEPENDENT_SOURCE_IDS.has(sourceId))
    .map(sourceId => EVIDENCE_SOURCE_FAMILIES[sourceId] || sourceId))).size;
  const causalSourceCount = independentLeads.filter(lead => contributingSourceIds(lead).some(sourceId => EVIDENCE_CAUSAL_SOURCE_IDS.has(sourceId))).length;
  // Crossref can improve provider diversity and recall, but it is a bibliographic
  // metadata index, not causal identification. Completion therefore requires at
  // least one causal provider plus two independent provider families.
  const complete = usable.length >= 2 && independentSourceCount >= 2 && independentSourceFamilyCount >= 2 && causalSourceCount >= 1 && relevantLeads.length > 0;
  return { sourceCount: sourceSearches.length, usableSourceCount: usable.length, failedSourceCount: failed.length, independentSourceCount, independentSourceFamilyCount, causalSourceCount, leadCount: uniqueLeads.length, requiredEvidence, evidenceComplete: complete, recommendationEligible: false, effectsImported: false, stoppingReason: sourceSearches.length === 0 ? 'no-evidence-searches' : failed.length === sourceSearches.length ? 'all-evidence-sources-failed' : uniqueLeads.length === 0 ? 'no-evidence-leads' : failed.length ? 'partial-evidence-source-failure' : independentSourceCount < 2 ? 'insufficient-independent-sources' : 'evidence-leads-acquired-not-validated' };
}
async function retrieveCivicExperimentRegistrySnapshot(source, options) {
  const fetcher = options.fetchImpl || globalThis.fetch;
  if (typeof fetcher !== 'function') throw new Error('fetch-unavailable');
  const cached = civicExperimentRegistrySnapshotCache.get(fetcher);
  if (cached && Date.now() - cached.cachedAt < CIVIC_EXPERIMENT_REGISTRY_CACHE_TTL_MS) {
    return cached.snapshot;
  }
  const snapshot = await retrieveEvidenceWithRetry(source, options);
  // The endpoint is a static, one-hour-CDN-cached registry. Reuse the exact
  // retrieved bytes/provenance across candidate evaluations in this process;
  // candidate relevance is still evaluated independently for every candidate.
  civicExperimentRegistrySnapshotCache.set(fetcher, { cachedAt: Date.now(), snapshot });
  return snapshot;
}
async function discoverCandidateEvidence({ problem, candidate, sources = null, fetchImpl, now = new Date(), rows = 10, retryAttempts = DEFAULT_EVIDENCE_RETRY_ATTEMPTS, retryBaseDelayMs = DEFAULT_EVIDENCE_RETRY_BASE_DELAY_MS, sleep, providerRequestSlot, signal, maxQueriesPerSource = EVIDENCE_SEARCH_MAX_QUERIES_PER_SOURCE } = {}) {
  if (!candidate?.id) throw new Error('candidate-required');
  if (!Number.isInteger(maxQueriesPerSource) || maxQueriesPerSource < 1 || maxQueriesPerSource > EVIDENCE_SEARCH_MAX_QUERIES_PER_SOURCE) throw new Error('evidence-query-limit-invalid');
  const supplied = Array.isArray(sources) ? sources : null;
  const selected = (supplied ? supplied : selectDefaultEvidenceSources(candidate, problem))
    .filter(sourceIsAuthoritative).map(source => canonicalEvidenceSource(source));
  const query = queryFor(candidate, problem);
  const discoveryTerms = evidenceConceptTokens(candidate?.discoveryText).slice(0, 8);
  const name = String(candidate?.name || '').trim();
  // Evidence retrieval is deliberately bounded. The previous fan-out issued up to
  // 8 queries per source per candidate, creating hundreds of external requests in the
  // 60-case battery and making availability/rate-limit failures look like semantic misses.
  const familyTerms = [...new Set(
    (Array.isArray(candidate?.interventionFamily) ? candidate.interventionFamily : [])
      .flatMap(family => EVIDENCE_FAMILY_TERMS[family] || [])
  )].slice(0, 3);
  // Literature indexes often fail on fully conjunctive queries even when the
  // candidate has relevant evidence. Keep independent candidate anchors in the
  // query set; relevance is still decided by evidenceLeadRelevance below.
  const discoveryPhrase = discoveryTerms.slice(0, 6).join(' ');
  const mechanismTerms = {
    'public-safety': ['violence prevention','violence interruption','focused deterrence','hot spots','community violence'],
    housing: ['supportive housing','rapid rehousing','housing first','homeless services'],
    'health-service': ['care navigation','community paramedicine','mobile clinic','integrated care'],
    employment: ['wage subsidy','supported employment','job training'],
    education: ['tutoring','mentoring','early childhood','school attendance'],
    'mobility-safety': ['traffic calming','speed management','protected bike lanes','pedestrian safety'],
    'climate-resilience': ['cooling centers','heat action','clean air shelters','home cooling'],
    'economic-support': ['cash transfer','income support','food voucher','subsidy']
  };
  const mechanismPhrase = [...new Set((candidate.interventionFamily || []).flatMap(f => mechanismTerms[f] || []))].slice(0, 4).join(' ');
  const diversifiedQueries = [...new Set([
    name,
    name + ' ' + problem,
    name + ' ' + familyTerms.join(' '),
    name + ' ' + mechanismPhrase,
    name + ' systematic review',
    name + ' meta analysis',
    name + ' implementation evaluation',
    name + ' impact evaluation',
    name + ' randomized trial',
    discoveryPhrase,
    problem + ' ' + familyTerms.join(' '),
    problem + ' ' + mechanismPhrase,
    problem + ' systematic review meta analysis',
    problem + ' implementation evaluation',
    query
  ].map(value => value.replace(/\s+/g, ' ').trim()).filter(value => value.length > 3))].slice(0, maxQueriesPerSource);
  const searches = [], rawLeads = [];
  for (const source of selected) {
    // Crossref is a DOI/metadata discovery index, not an independent evidence
    // family. Keep its fallback fan-out deliberately small so slow serialized
    // metadata lookups cannot dominate a multi-case decision/evidence run.
    const providerQueries = source.sourceId === 'campbell-evidence' ? diversifiedQueries.slice(0, 2)
      : source.sourceId === 'civic-experiment-registry' ? diversifiedQueries.slice(0, 1)
      : source.sourceId === 'crossref-works' ? diversifiedQueries.slice(0, Math.min(EVIDENCE_CROSSREF_MAX_QUERIES_PER_SOURCE, maxQueriesPerSource))
      : diversifiedQueries;
    for (const searchQuery of providerQueries) {
      try {
        const url = buildEvidenceSearchUrl(source, searchQuery);
        const retrievalSource = { ...source, url };
        const retrievalOptions = { fetchImpl, now, retryAttempts, retryOnRateLimit: source.sourceId !== 'crossref-works', retryBaseDelayMs, ...(sleep ? { sleep } : {}), ...(providerRequestSlot ? { providerRequestSlot } : {}), ...(signal ? { signal } : {}) };
        const snapshot = source.sourceId === 'civic-experiment-registry'
          ? await retrieveCivicExperimentRegistrySnapshot(retrievalSource, retrievalOptions)
          : await retrieveEvidenceWithRetry(retrievalSource, retrievalOptions);
        const payload = parsePayload(snapshot.bytes, snapshot.retrieval.contentType);
        if (source.sourceId === 'campbell-evidence') {
          if (payload.format !== 'text/html') throw new Error('campbell-evidence-response-not-html');
        } else if (payload.format !== 'json') throw new Error('evidence-discovery-response-not-json');
        let evidencePayload = payload.format === 'text/html' ? { format: 'text/html', value: payload.value } : payload.value;
        if (source.sourceId === 'pubmed-eutils') {
          const ids = Array.isArray(evidencePayload?.esearchresult?.idlist) ? evidencePayload.esearchresult.idlist.slice(0,20) : [];
          if (ids.length) {
            const summarySnapshot = await retrieveEvidenceWithRetry({ ...source, url: buildPubmedSummaryUrl(source, ids) }, { fetchImpl, now, retryAttempts, retryBaseDelayMs, ...(sleep ? { sleep } : {}), ...(providerRequestSlot ? { providerRequestSlot } : {}), ...(signal ? { signal } : {}) });
            const summaryPayload = parsePayload(summarySnapshot.bytes, summarySnapshot.retrieval.contentType);
            if (summaryPayload.format !== 'json') throw new Error('pubmed-summary-response-not-json');
            const abstractSnapshot = await retrieveEvidenceWithRetry({ ...source, url: buildPubmedAbstractUrl(source, ids) }, { fetchImpl, now, retryAttempts, retryBaseDelayMs, ...(sleep ? { sleep } : {}), ...(providerRequestSlot ? { providerRequestSlot } : {}), ...(signal ? { signal } : {}) });
            const abstractText = Buffer.from(abstractSnapshot.bytes).toString('utf8');
            evidencePayload = { ...evidencePayload, _vidikSummaries: summaryPayload.value?.result || {}, _vidikAbstracts: extractPubmedAbstracts(abstractText) };
          }
        }
        const found = extractEvidenceLeads(evidencePayload, source, candidate, problem);
        rawLeads.push(...found);
        searches.push({ sourceId: source.sourceId, status: found.length ? 'evidence-leads-found' : 'searched-empty', query: searchQuery, candidatesReturned: found.length, provenance: snapshot.retrieval, failureReason: null });
        // Stop once this source has produced relevant leads. Independence still requires
        // a second source; extra queries after success only add external load.
        const candidateMatched = found.filter(lead => lead.relevanceStatus === 'candidate-match' || lead.relevanceStatus === 'verified').length;
        if (candidateMatched >= EVIDENCE_SEARCH_STOP_AFTER_CANDIDATE_LEADS) break;
      } catch (error) {
        if (signal?.aborted) throw signal.reason || new Error('evidence-discovery-aborted');
        searches.push({ sourceId: source.sourceId, status: 'search-failed', query: searchQuery, candidatesReturned: 0, provenance: null, failureReason: error?.message || 'evidence-discovery-failed', failureStatus: error?.status || null, providerReason: error?.providerReason || null, retryAfterMs: Number.isFinite(error?.retryAfterMs) ? error.retryAfterMs : null });
        if (Number.isFinite(error?.retryAfterMs) && error.retryAfterMs > 30000) break;
      }
    }
    const interimSufficiency = assessEvidenceSufficiency({
      sourceSearches: searches,
      evidenceLeads: deduplicateEvidenceLeads(rawLeads),
      requiredEvidence: candidate.requiredEvidence || ['causal','implementation','cost','equity']
    });
    if (interimSufficiency.evidenceComplete) break;
  }
  const evidenceLeads = deduplicateEvidenceLeads(rawLeads);
  const sufficiency = assessEvidenceSufficiency({ sourceSearches: searches, evidenceLeads, requiredEvidence: candidate.requiredEvidence || ['causal','implementation','cost','equity'] });
  const sourceDiagnostics = Object.fromEntries(selected.map(source => {
    const providerLeads = evidenceLeads.filter(lead => (lead.sourceIds || [lead.sourceId]).includes(source.sourceId));
    return [source.sourceId, {
      sourceFamily: EVIDENCE_SOURCE_FAMILIES[source.sourceId] || source.sourceId,
      sourceRole: EVIDENCE_CAUSAL_SOURCE_IDS.has(source.sourceId) ? 'causal-research-index' : 'supporting-literature-index',
      attempted: searches.filter(search => search.sourceId === source.sourceId).length,
      failed: searches.filter(search => search.sourceId === source.sourceId && search.status === 'search-failed').length,
      rawLeads: rawLeads.filter(lead => lead.sourceId === source.sourceId).length,
      uniqueLeads: providerLeads.length,
      candidateMatches: providerLeads.filter(lead => ['candidate-match','verified'].includes(lead.relevanceStatus)).length,
      duplicatesMerged: Math.max(0, rawLeads.filter(lead => lead.sourceId === source.sourceId).length - providerLeads.length),
      sharedAcrossProviders: providerLeads.filter(lead => (lead.sourceIds || []).length > 1).length
    }];
  }));
  return { schemaVersion: 'vidik.source-driven-evidence-discovery.v5', problem, candidateId: candidate.id, query, diversifiedQueries, sourceDiagnostics, sourceSearches: searches, evidenceLeads, evidenceSufficiency: sufficiency, evidenceComplete: sufficiency.evidenceComplete === true, recommendationEligible: false, effectsImported: false, discoveryHash: sha256({ problem, candidateId: candidate.id, searches, evidenceLeads }) };
}
async function discoverCandidateUniverseEvidence({ problem, candidates = [], sources = null, fetchImpl, now = new Date(), rows = 10, maxCandidates = 3, maxQueriesPerSource = EVIDENCE_SEARCH_MAX_QUERIES_PER_SOURCE, runCandidate = (_candidate, callback) => callback(), providerRequestSlot, signal } = {}) {
  const selectedCandidates = (Array.isArray(candidates) ? candidates : []).filter(candidate => candidate?.id).slice(0, Math.max(1, Math.min(10, maxCandidates)));
  const results = [];
  for (const candidate of selectedCandidates) {
    results.push(await runCandidate(candidate, () => discoverCandidateEvidence({ problem, candidate, sources, fetchImpl, now, rows, maxQueriesPerSource, providerRequestSlot, signal })));
  }
  const relevantLeads = results.flatMap(result => result.evidenceLeads || []).filter(lead => lead.relevanceStatus === 'candidate-match' || lead.relevanceStatus === 'verified');
  const independentSources = [...new Set(relevantLeads.map(lead => lead.sourceId))];
  return {
    schemaVersion: 'vidik.source-driven-evidence-universe.v1',
    problem,
    candidatesChecked: results.length,
    maxCandidates,
    candidateEvidence: results,
    independentEvidenceSources: independentSources,
    candidatesWithIndependentEvidence: results.filter(result => result.evidenceSufficiency?.independentSourceCount >= 2).map(result => result.candidateId),
    evidenceComplete: results.some(result => result.evidenceComplete === true),
    recommendationEligible: false,
    effectsImported: false
  };
}
module.exports = { selectDefaultEvidenceSources, DEFAULT_EVIDENCE_SOURCE_IDS, DEFAULT_EVIDENCE_RETRY_ATTEMPTS, DEFAULT_EVIDENCE_RETRY_BASE_DELAY_MS, isRetryableEvidenceError, retrieveEvidenceWithRetry, EVIDENCE_SOURCE_IDS, EVIDENCE_SOURCE_FAMILIES, EVIDENCE_INDEPENDENT_SOURCE_IDS, EVIDENCE_CAUSAL_SOURCE_IDS, queryFor, evidenceLeadRelevant, evidenceLeadRelevance, buildPubmedSummaryUrl, buildPubmedAbstractUrl, extractPubmedAbstracts, buildEvidenceSearchUrl, canonicalEvidenceSource, sourceIsAuthoritative, extractEvidenceLeads, sanitizeEvidenceLead, deduplicateEvidenceLeads, assessEvidenceSufficiency, discoverCandidateEvidence, discoverCandidateUniverseEvidence };
