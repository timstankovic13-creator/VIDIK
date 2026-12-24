'use strict';

const {
  discoverCandidateEvidence,
  selectDefaultEvidenceSources
} = require('../js/source-driven-evidence-discovery');

const samples = [
  {
    id: 'violent-crime',
    problem: 'reduce violent crime',
    candidate: { id: 'sample:violent-crime', name: 'community violence intervention', interventionFamily: ['public-safety'], discoveryText: 'community violence intervention and street outreach to reduce violence' }
  },
  {
    id: 'food-insecurity',
    problem: 'reduce food insecurity',
    candidate: { id: 'sample:food-insecurity', name: 'food voucher', interventionFamily: ['food-access'], discoveryText: 'food voucher and food assistance program evaluation' }
  },
  {
    id: 'construction-permitting',
    problem: 'reduce construction permitting delays',
    candidate: { id: 'sample:construction-permitting', name: 'digital permitting', interventionFamily: ['regulatory'], discoveryText: 'online construction permit applications and faster permit processing' }
  },
  {
    id: 'gun-violence',
    problem: 'reduce gun violence',
    candidate: { id: 'sample:gun-violence', name: 'focused deterrence', interventionFamily: ['public-safety'], discoveryText: 'focused deterrence and group violence intervention for firearm violence' }
  },
  {
    id: 'flood-damage',
    problem: 'reduce flood damage',
    candidate: { id: 'sample:flood-damage', name: 'stormwater management', interventionFamily: ['climate-resilience'], discoveryText: 'stormwater infrastructure and flood mitigation interventions' }
  },
  {
    id: 'air-pollution',
    problem: 'reduce air pollution',
    candidate: { id: 'sample:air-pollution', name: 'air pollution control', interventionFamily: ['environmental'], discoveryText: 'air pollution controls and emissions reduction interventions' }
  },
  {
    id: 'small-business-survival',
    problem: 'improve small business survival',
    candidate: { id: 'sample:small-business-survival', name: 'small business grant', interventionFamily: ['economic-support'], discoveryText: 'small business grants and business advisory support' }
  },
  {
    id: 'hiring-success',
    problem: 'improve hiring success',
    candidate: { id: 'sample:hiring-success', name: 'structured hiring assessment', interventionFamily: ['employment'], discoveryText: 'structured hiring assessments and evidence-based recruitment' }
  },
  {
    id: 'senior-social-isolation',
    problem: 'reduce social isolation among seniors',
    candidate: { id: 'sample:senior-social-isolation', name: 'social prescribing', interventionFamily: ['health-service'], discoveryText: 'social prescribing and community connection for older adults' }
  },
  {
    id: 'disaster-preparedness',
    problem: 'improve disaster preparedness',
    candidate: { id: 'sample:disaster-preparedness', name: 'community emergency preparedness training', interventionFamily: ['infrastructure'], discoveryText: 'community disaster preparedness, emergency training and response coordination' }
  },
  {
    id: 'hospital-waiting-times',
    problem: 'reduce hospital waiting times',
    candidate: { id: 'sample:hospital-waiting-times', name: 'hospital queue management', interventionFamily: ['public-service'], discoveryText: 'hospital patient flow, queue management and appointment scheduling' }
  },
  {
    id: 'digital-access',
    problem: 'reduce digital access gaps',
    candidate: { id: 'sample:digital-access', name: 'broadband subsidy', interventionFamily: ['digital-access'], discoveryText: 'broadband subsidy and affordable internet access programs' }
  }
];

const PRIMARY_PROVIDERS = new Set(['openaire-graph', 'core-works', 'campbell-evidence']);

function increment(target, key, amount = 1) {
  target[key] = (target[key] || 0) + amount;
}

async function main() {
  const credentialState = {
    openAireApiToken: Boolean(process.env.OPENAIRE_API_TOKEN),
    openAireClientId: Boolean(process.env.OPENAIRE_CLIENT_ID),
    openAireClientSecret: Boolean(process.env.OPENAIRE_CLIENT_SECRET),
    coreApiKey: Boolean(process.env.CORE_API_KEY),
    coreCommercialUseApproved: process.env.CORE_COMMERCIAL_USE_APPROVED === 'true'
  };
  const providerConfigured = Boolean(
    credentialState.openAireApiToken ||
    (credentialState.openAireClientId && credentialState.openAireClientSecret) ||
    (credentialState.coreApiKey && credentialState.coreCommercialUseApproved)
  );
  if (!providerConfigured) {
    console.log('VIDIK_EVIDENCE_SAMPLE_SKIPPED ' + JSON.stringify(credentialState));
    return;
  }

  const totals = {
    cases: samples.length,
    primaryProviderAttempts: 0,
    primaryProviderResponses: 0,
    primaryCandidateMatchCases: 0,
    evidenceCompleteCases: 0,
    independentStudyRecords: 0,
    providerAttempts: {},
    providerFailures: {}
  };

  for (const sample of samples) {
    const selected = selectDefaultEvidenceSources(sample.candidate, sample.problem);
    const result = await discoverCandidateEvidence({
      problem: sample.problem,
      candidate: sample.candidate,
      maxQueriesPerSource: 2,
      rows: 10
    });

    const primarySearches = result.sourceSearches.filter(search => PRIMARY_PROVIDERS.has(search.sourceId));
    const primaryLeads = result.evidenceLeads.filter(lead =>
      (lead.sourceIds || [lead.sourceId]).some(sourceId => PRIMARY_PROVIDERS.has(sourceId)) &&
      ['candidate-match', 'verified'].includes(lead.relevanceStatus)
    );

    for (const search of result.sourceSearches) {
      increment(totals.providerAttempts, search.sourceId);
      if (search.status === 'search-failed') increment(totals.providerFailures, search.sourceId);
    }
    totals.primaryProviderAttempts += primarySearches.length;
    totals.primaryProviderResponses += primarySearches.filter(search => search.status !== 'search-failed').length;
    if (primaryLeads.length) totals.primaryCandidateMatchCases += 1;
    if (result.evidenceComplete) totals.evidenceCompleteCases += 1;
    totals.independentStudyRecords += result.evidenceSufficiency.independentSourceCount;

    const civicRegistrySearches = result.sourceSearches.filter(search => search.sourceId === 'civic-experiment-registry');
    const civicRegistryLeads = result.evidenceLeads.filter(lead => lead.sourceId === 'civic-experiment-registry');
    const civicRegistryMatchedLeads = civicRegistryLeads.filter(lead =>
      ['candidate-match', 'verified'].includes(lead.relevanceStatus)
    );
    console.log('VIDIK_EVIDENCE_SAMPLE_CASE ' + JSON.stringify({
      id: sample.id,
      problem: sample.problem,
      selectedProviders: selected.map(source => source.sourceId),
      primaryProviderSearches: primarySearches.map(search => ({
        sourceId: search.sourceId,
        status: search.status,
        candidatesReturned: search.candidatesReturned || 0,
        failureReason: search.failureReason || null,
        providerReason: search.providerReason || null
      })),
      civicExperimentRegistry: {
        searches: civicRegistrySearches.map(search => ({
          status: search.status,
          candidatesReturned: search.candidatesReturned || 0,
          failureReason: search.failureReason || null
        })),
        matchedLeadCount: civicRegistryMatchedLeads.length,
        leadIds: civicRegistryMatchedLeads.map(lead => lead.provenance?.externalId).filter(Boolean),
        independentFamilyCredit: false
      },
      evidenceLeadCount: result.evidenceLeads.length,
      primaryCandidateMatchedLeadCount: primaryLeads.length,
      independentStudyCount: result.evidenceSufficiency.independentSourceCount,
      independentSourceFamilyCount: result.evidenceSufficiency.independentSourceFamilyCount,
      causalSourceCount: result.evidenceSufficiency.causalSourceCount,
      evidenceComplete: result.evidenceComplete,
      stoppingReason: result.evidenceSufficiency.stoppingReason
    }));
  }

  console.log('VIDIK_EVIDENCE_SAMPLE_SUMMARY ' + JSON.stringify(totals));
  if (totals.primaryProviderAttempts === 0 || totals.primaryProviderResponses === 0) {
    throw new Error('no-authenticated-primary-evidence-provider-returned-a-response');
  }
}

main().catch(error => {
  console.error('VIDIK_EVIDENCE_SAMPLE_FAILED ' + String(error?.message || error));
  process.exitCode = 1;
});
