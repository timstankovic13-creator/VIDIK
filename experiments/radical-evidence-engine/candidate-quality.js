'use strict';

function classifyCatalogueRecord(candidate = {}) {
  const title = String(candidate.name || candidate.title || '').toLowerCase();
  const description = String(candidate.discoveryText || candidate.description || candidate.notes || '').toLowerCase();
  const text = title + ' ' + description;
  if (/\b(table|tables|indicator|indicators|statistics|statistical|percent|percentage|rate|rates|series|by province|by gender|population aged|time series)\b/.test(text)) {
    return 'statistical-indicator';
  }
  if (/\b(evaluation|evaluations|impact(s)?|effectiveness|research report|research study|assessment report|outcome report|measured outcomes)\b/.test(text)) {
    return 'evaluation-or-outcome';
  }
  const administrativeTitle = /\b(financials|expenditure|expenditures|benefit payments|contributions|client data|service providers|funded projects|funding allocation|financial data|roster|register)\b/.test(title);
  const interventionTitle = /\b(job placement|wage subsidy|program|programme|service|initiative|intervention|scheme|subsidy|apprenticeship|training|response|prevention|treatment|support)\b/.test(title);
  if (interventionTitle && !administrativeTitle) return 'program-or-service';
  if (/\b(financials|expenditure|expenditures|benefit payments|contributions|client data|service providers|funded projects|funding allocation|financial data|roster|register)\b/.test(text)) {
    return 'funding-or-administration';
  }
  return 'unclassified';
}

function summarizeCandidateRecordTypes(candidates = []) {
  const counts = {};
  for (const candidate of candidates) {
    const type = classifyCatalogueRecord(candidate);
    counts[type] = (counts[type] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

module.exports = { classifyCatalogueRecord, summarizeCandidateRecordTypes };
