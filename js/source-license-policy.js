'use strict';

const DEFAULT_OPEN_LICENSE_IDS = Object.freeze(['cc-by','cc-by-4.0','cc0','cc-zero','odc-pddl']);

function filterCataloguePackagesByLicense(payload, source = {}) {
  if (source.licensePolicy !== 'package-allowlist') return { payload, rejections: [], acceptedCount: Array.isArray(payload?.result?.results) ? payload.result.results.length : null };
  const results = payload?.result?.results;
  if (!Array.isArray(results)) return { payload, rejections: [{ reason: 'catalogue-license-metadata-unavailable', sourceId: source.sourceId || null }], acceptedCount: 0 };
  const allowed = new Set((source.allowedLicenseIds || DEFAULT_OPEN_LICENSE_IDS).map(value => String(value).toLowerCase()));
  const accepted = [], rejections = [];
  for (const item of results) {
    const licenseId = String(item?.license_id || item?.license || '').trim().toLowerCase();
    if (allowed.has(licenseId)) accepted.push(item);
    else rejections.push({ reason: 'source-license-not-cleared', sourceId: source.sourceId || null, datasetId: item?.id || null, licenseId: licenseId || null });
  }
  return { payload: { ...payload, result: { ...payload.result, results: accepted } }, rejections, acceptedCount: accepted.length };
}

module.exports = { DEFAULT_OPEN_LICENSE_IDS, filterCataloguePackagesByLicense };
