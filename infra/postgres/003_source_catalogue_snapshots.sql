-- VIDIK governed source catalogue and bounded tenant-isolated evidence snapshots.
-- Apply after the canonical 001_vidik_core.sql schema. That baseline already contains the tenant-integrity constraints from the historical 002 hardening migration.
-- Application transactions MUST set app.tenant_id from verified server identity.

CREATE TABLE IF NOT EXISTS vidik_source_catalogue (
  source_id text PRIMARY KEY,
  provider text NOT NULL,
  jurisdiction text NOT NULL,
  domain text NOT NULL,
  capability_classes text[] NOT NULL DEFAULT '{}',
  access_method text NOT NULL,
  endpoint_origin text NOT NULL,
  query_templates jsonb NOT NULL DEFAULT '{}'::jsonb,
  supported_formats text[] NOT NULL DEFAULT ARRAY['json']::text[],
  license text,
  freshness_expectation interval,
  adapter_version text NOT NULL,
  auth_requirement text NOT NULL DEFAULT 'public',
  auth_reference text,
  rate_limit_min_interval_ms integer NOT NULL DEFAULT 0 CHECK (rate_limit_min_interval_ms >= 0),
  concurrency_group text NOT NULL,
  retry_after_policy text NOT NULL DEFAULT 'respect' CHECK (retry_after_policy IN ('respect','provider-default','not-applicable')),
  fallback_source_ids text[] NOT NULL DEFAULT '{}',
  enabled boolean NOT NULL DEFAULT true,
  catalogue_version integer NOT NULL DEFAULT 1 CHECK (catalogue_version > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (endpoint_origin ~ '^https://[^/]+$'),
  CHECK (auth_requirement IN ('public','api-key','oauth','institutional')),
  CHECK (auth_reference IS NULL OR auth_reference !~* '(secret|token|password|api[_-]?key)=[^&[:space:]]+')
);

INSERT INTO public.vidik_source_catalogue
  (source_id, provider, jurisdiction, domain, capability_classes, access_method, endpoint_origin,
   query_templates, supported_formats, license, adapter_version, auth_requirement, auth_reference,
   rate_limit_min_interval_ms, concurrency_group, retry_after_policy, enabled)
VALUES
  ('ca-open-government', 'Government of Canada Open Government Portal', 'CA', 'local-baseline', ARRAY['local-baseline'], 'ckan-action-api', 'https://open.canada.ca', '{}'::jsonb, ARRAY['json'], 'Open Government Licence - Canada', '1', 'public', NULL, 0, 'open-canada', 'respect', true),
  ('ca-program-discovery', 'Government of Canada Open Government Portal', 'CA', 'intervention-universe', ARRAY['intervention-universe'], 'ckan-action-api', 'https://open.canada.ca', '{}'::jsonb, ARRAY['json'], 'Open Government Licence - Canada', '1', 'public', NULL, 0, 'open-canada', 'respect', true),
  ('ca-ontario-program-discovery', 'Ontario Data Catalogue', 'CA', 'intervention-universe', ARRAY['intervention-universe'], 'ckan-action-api', 'https://data.ontario.ca', '{}'::jsonb, ARRAY['json'], NULL, '1', 'public', NULL, 0, 'ontario-data', 'respect', true),
  ('us-open-data-program-discovery', 'Data.gov public Catalog JSON API', 'US', 'intervention-universe', ARRAY['intervention-universe'], 'public-json-search-api', 'https://api.gsa.gov', '{}'::jsonb, ARRAY['json'], NULL, '1', 'api-key', 'env:DATAGOV_API_KEY', 0, 'us-datagov', 'respect', true),
  ('fema-hma-projects', 'FEMA OpenFEMA Hazard Mitigation Assistance Projects', 'US', 'intervention-universe', ARRAY['intervention-universe'], 'odata-api', 'https://www.fema.gov', '{}'::jsonb, ARRAY['json'], NULL, '1', 'public', NULL, 0, 'fema-open', 'respect', true),
  ('fema-hma-subapplications', 'FEMA OpenFEMA HMA Subapplications (FEMA GO)', 'US', 'intervention-universe', ARRAY['intervention-universe'], 'odata-api', 'https://www.fema.gov', '{}'::jsonb, ARRAY['json'], NULL, '1', 'public', NULL, 0, 'fema-open', 'respect', true),
  ('fema-hma-project-site-inventories', 'FEMA OpenFEMA HMA Project Site Inventories (FEMA GO)', 'US', 'intervention-universe', ARRAY['intervention-universe'], 'odata-api', 'https://www.fema.gov', '{}'::jsonb, ARRAY['json'], NULL, '1', 'public', NULL, 0, 'fema-open', 'respect', true),
  ('uk-gov-program-discovery', 'GOV.UK Search API', 'UK', 'intervention-universe', ARRAY['intervention-universe'], 'govuk-search-api', 'https://www.gov.uk', '{}'::jsonb, ARRAY['json'], NULL, '1', 'public', NULL, 0, 'govuk', 'respect', true),
  ('uk-open-data-program-discovery', 'UK Government Data Service', 'UK', 'intervention-universe', ARRAY['intervention-universe'], 'ckan-action-api', 'https://ckan.publishing.service.gov.uk', '{}'::jsonb, ARRAY['json'], NULL, '1', 'public', NULL, 0, 'uk-data', 'respect', true),
  ('au-open-data-program-discovery', 'Australian Government Data Catalogue', 'AU', 'intervention-universe', ARRAY['intervention-universe'], 'ckan-action-api', 'https://data.gov.au', '{}'::jsonb, ARRAY['json'], NULL, '1', 'public', NULL, 0, 'au-data-gov', 'respect', false),
  ('au-austender-ocds', 'Australian Government Department of Finance / AusTender', 'AU', 'cost-resource', ARRAY['procurement-notices','supplier','contract-value','agency-spend'], 'ocds-rest-api', 'https://api.tenders.gov.au', '{"dateSearchFields":["contractPublished","contractStart","contractEnd","contractLastModified"],"maxWindowDays":1,"excludedFields":["tender.title","tender.documents"]}'::jsonb, ARRAY['json'], 'CC BY 3.0 AU (Approach to Market materials excluded)', '1', 'public', NULL, 2000, 'austender-ocds', 'respect', true),
  ('sa-open-data-program-discovery', 'South Australian Government Data Directory', 'SA', 'intervention-universe', ARRAY['intervention-universe'], 'ckan-action-api', 'https://data.sa.gov.au', '{"licensePolicy":"package-allowlist","allowedLicenseIds":["cc-by","cc-by-4.0","cc0","cc-zero","odc-pddl"],"queryLimit":2}'::jsonb, ARRAY['json'], 'package-allowlist', '1', 'public', NULL, 1000, 'sa-data', 'respect', true),
  ('vic-open-data-program-discovery', 'DataVic Victorian Government Data Catalogue', 'VIC', 'intervention-universe', ARRAY['intervention-universe'], 'ckan-action-api', 'https://discover.data.vic.gov.au', '{"licensePolicy":"package-allowlist","allowedLicenseIds":["cc-by","cc-by-4.0","cc0","cc-zero","odc-pddl"],"queryLimit":2}'::jsonb, ARRAY['json'], 'package-allowlist', '1', 'public', NULL, 1000, 'vic-data', 'respect', true),
  ('nz-open-data-program-discovery', 'New Zealand Government Data Service', 'NZ', 'intervention-universe', ARRAY['intervention-universe'], 'ckan-action-api', 'https://catalogue.data.govt.nz', '{}'::jsonb, ARRAY['json'], NULL, '1', 'public', NULL, 0, 'nz-data', 'respect', true),
  ('ie-open-data-program-discovery', 'Ireland Open Data Portal', 'IE', 'intervention-universe', ARRAY['intervention-universe'], 'ckan-action-api', 'https://data.gov.ie', '{}'::jsonb, ARRAY['json'], NULL, '1', 'public', NULL, 0, 'ie-data', 'respect', true),
  ('ca-procurement-program-discovery', 'Government of Canada Open Government Portal', 'CA', 'cost-resource', ARRAY['cost-resource'], 'ckan-action-api', 'https://open.canada.ca', '{}'::jsonb, ARRAY['json'], 'Open Government Licence - Canada', '1', 'public', NULL, 0, 'open-canada', 'respect', true),
  ('oecd-local-data', 'OECD Local Data Portal', 'international', 'population-equity', ARRAY['population-equity'], 'sdmx-api', 'https://sdmx.oecd.org', '{}'::jsonb, ARRAY['json'], NULL, '1', 'public', NULL, 0, 'oecd', 'respect', true),
  ('world-bank-indicators', 'World Bank', 'international', 'comparator-innovation', ARRAY['comparator-innovation'], 'indicators-api', 'https://api.worldbank.org', '{}'::jsonb, ARRAY['json'], NULL, '1', 'public', NULL, 0, 'world-bank', 'respect', true),
  ('semantic-scholar-papers', 'Semantic Scholar Academic Graph', 'international', 'causal-evidence', ARRAY['causal-evidence'], 'paper-search-api', 'https://api.semanticscholar.org', '{}'::jsonb, ARRAY['json'], 'Default API terms are non-commercial; disabled pending expanded commercial license', '1', 'public', NULL, 1000, 'semantic-scholar', 'respect', false),
  ('openalex-works', 'OpenAlex', 'international', 'causal-evidence', ARRAY['causal-evidence'], 'works-api', 'https://api.openalex.org', '{}'::jsonb, ARRAY['json'], NULL, '1', 'public', NULL, 1000, 'openalex', 'respect', true),
  ('core-works', 'CORE Open Access Research Aggregator', 'international', 'causal-evidence', ARRAY['causal-evidence'], 'core-v3-works-search-api', 'https://api.core.ac.uk', '{}'::jsonb, ARRAY['json'], 'commercial-approval-required; per-record content terms apply', '1', 'api-key', 'env:CORE_API_KEY', 2000, 'core', 'respect', true),
  ('pubmed-eutils', 'U.S. National Library of Medicine / NCBI', 'international', 'causal-evidence', ARRAY['causal-evidence'], 'eutils-api', 'https://eutils.ncbi.nlm.nih.gov', '{}'::jsonb, ARRAY['json'], 'public bibliographic metadata; abstracts subject to NLM/record-level reuse terms', '1', 'public', NULL, 1000, 'pubmed', 'respect', true),
  ('crossref-works', 'Crossref', 'international', 'causal-evidence', ARRAY['causal-evidence'], 'works-api', 'https://api.crossref.org', '{}'::jsonb, ARRAY['json'], 'CC0 bibliographic metadata; abstracts remain publisher/author copyrighted', '1', 'public', NULL, 1100, 'crossref', 'respect', true),
  ('openaire-graph', 'OpenAIRE Graph', 'international', 'causal-evidence', ARRAY['causal-evidence'], 'graph-v4-search-api', 'https://api.openaire.eu', '{}'::jsonb, ARRAY['json'], 'CC-BY OpenAIRE metadata; attribution required; raw graph data must not be redistributed', '1', 'public', NULL, 60000, 'openaire', 'respect', true),
  ('europe-pmc', 'Europe PMC', 'international', 'causal-evidence', ARRAY['causal-evidence'], 'rest-literature-search-api', 'https://www.ebi.ac.uk', '{}'::jsonb, ARRAY['json'], NULL, '1', 'public', NULL, 1000, 'europe-pmc', 'respect', true),
  ('who-gho-odata', 'World Health Organization Global Health Observatory', 'international', 'population-equity', ARRAY['population-equity'], 'odata-api', 'https://ghoapi.azureedge.net', '{}'::jsonb, ARRAY['json'], NULL, '1', 'public', NULL, 0, 'who-gho', 'respect', true),
  ('campbell-evidence', 'Campbell Collaboration', 'international', 'causal-evidence', ARRAY['causal-evidence'], 'review-index', 'https://www.campbellcollaboration.org', '{}'::jsonb, ARRAY['json'], NULL, '1', 'public', NULL, 0, 'campbell', 'respect', true),
  ('campbell-crime-justice', 'Campbell Collaboration Crime and Justice', 'international', 'causal-evidence', ARRAY['causal-evidence'], 'review-index', 'https://www.campbellcollaboration.org', '{}'::jsonb, ARRAY['json'], NULL, '1', 'public', NULL, 0, 'campbell', 'respect', true)
ON CONFLICT (source_id) DO UPDATE SET
  provider = EXCLUDED.provider, jurisdiction = EXCLUDED.jurisdiction, domain = EXCLUDED.domain,
  capability_classes = EXCLUDED.capability_classes, access_method = EXCLUDED.access_method,
  endpoint_origin = EXCLUDED.endpoint_origin, query_templates = EXCLUDED.query_templates,
  supported_formats = EXCLUDED.supported_formats, license = EXCLUDED.license,
  adapter_version = EXCLUDED.adapter_version, auth_requirement = EXCLUDED.auth_requirement,
  auth_reference = EXCLUDED.auth_reference, rate_limit_min_interval_ms = EXCLUDED.rate_limit_min_interval_ms,
  concurrency_group = EXCLUDED.concurrency_group, retry_after_policy = EXCLUDED.retry_after_policy,
  enabled = EXCLUDED.enabled, updated_at = now();

CREATE TABLE IF NOT EXISTS public.vidik_tenant_snapshot_usage (
  tenant_id uuid PRIMARY KEY REFERENCES vidik_tenants(id),
  used_bytes bigint NOT NULL DEFAULT 0 CHECK (used_bytes >= 0),
  max_bytes bigint NOT NULL DEFAULT 67108864 CHECK (max_bytes >= 0),
  max_snapshot_bytes bigint NOT NULL DEFAULT 2097152 CHECK (max_snapshot_bytes >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (used_bytes <= max_bytes)
);

CREATE TABLE IF NOT EXISTS public.vidik_source_snapshots (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL DEFAULT current_setting('app.tenant_id', true)::uuid,
  source_id text NOT NULL REFERENCES vidik_source_catalogue(source_id),
  query_template_id text,
  query_fingerprint text NOT NULL CHECK (query_fingerprint ~ '^[a-f0-9]{64}$'),
  request_fingerprint text NOT NULL CHECK (request_fingerprint ~ '^[a-f0-9]{64}$'),
  retrieval_status text NOT NULL CHECK (retrieval_status IN (
    'success','empty','rate-limited','quota-exhausted','upstream-5xx',
    'upstream-4xx','transport','timeout','parse-failure','response-size-limit',
    'configuration','policy-rejected','unknown'
  )),
  http_status integer CHECK (http_status BETWEEN 100 AND 599),
  retrieved_at timestamptz NOT NULL,
  content_sha256 text CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[a-f0-9]{64}$'),
  content_type text,
  uncompressed_bytes bigint CHECK (uncompressed_bytes IS NULL OR uncompressed_bytes >= 0),
  record_count integer CHECK (record_count IS NULL OR record_count >= 0),
  parser_version text,
  adapter_version text NOT NULL,
  evidence_state text NOT NULL DEFAULT 'unreviewed' CHECK (evidence_state IN ('unreviewed','accepted','rejected','not-applicable')),
  rejection_reason text,
  payload_state text NOT NULL DEFAULT 'metadata-only' CHECK (payload_state IN ('metadata-only','compressed')),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id) REFERENCES vidik_tenants(id),
  CHECK (retrieval_status <> 'empty' OR record_count IS NULL OR record_count = 0),
  CHECK (evidence_state <> 'rejected' OR rejection_reason IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_vidik_source_snapshots_tenant_time
  ON public.vidik_source_snapshots(tenant_id, retrieved_at DESC);
CREATE INDEX IF NOT EXISTS idx_vidik_source_snapshots_tenant_source
  ON public.vidik_source_snapshots(tenant_id, source_id, retrieved_at DESC);
CREATE INDEX IF NOT EXISTS idx_vidik_source_snapshots_expiry
  ON public.vidik_source_snapshots(expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.vidik_source_snapshot_payloads (
  tenant_id uuid NOT NULL,
  snapshot_id uuid NOT NULL,
  compressed_payload bytea NOT NULL,
  compressed_sha256 text NOT NULL CHECK (compressed_sha256 ~ '^[a-f0-9]{64}$'),
  compressed_bytes integer GENERATED ALWAYS AS (octet_length(compressed_payload)) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, snapshot_id),
  FOREIGN KEY (tenant_id, snapshot_id)
    REFERENCES public.vidik_source_snapshots(tenant_id, id) ON DELETE CASCADE,
  CHECK (octet_length(compressed_payload) <= 2097152)
);

ALTER TABLE public.vidik_tenant_snapshot_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vidik_source_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vidik_source_snapshot_payloads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vidik_tenant_snapshot_usage FORCE ROW LEVEL SECURITY;
ALTER TABLE public.vidik_source_snapshots FORCE ROW LEVEL SECURITY;
ALTER TABLE public.vidik_source_snapshot_payloads FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS vidik_snapshot_usage_tenant_isolation ON public.vidik_tenant_snapshot_usage;
CREATE POLICY vidik_snapshot_usage_tenant_isolation ON public.vidik_tenant_snapshot_usage
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

DROP POLICY IF EXISTS vidik_source_snapshots_tenant_isolation ON public.vidik_source_snapshots;
CREATE POLICY vidik_source_snapshots_tenant_isolation ON public.vidik_source_snapshots
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

DROP POLICY IF EXISTS vidik_snapshot_payloads_tenant_isolation ON public.vidik_source_snapshot_payloads;
CREATE POLICY vidik_snapshot_payloads_tenant_isolation ON public.vidik_source_snapshot_payloads
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- Explicitly returns false when a payload exceeds per-object or tenant quota.
-- The caller must retain the snapshot metadata and report metadata-only storage.
CREATE OR REPLACE FUNCTION vidik_store_source_snapshot_payload(
  p_snapshot_id uuid,
  p_payload bytea,
  p_compressed_sha256 text
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_tenant_id uuid;
  v_size bigint;
  v_existing_hash text;
BEGIN
  v_tenant_id := current_setting('app.tenant_id', true)::uuid;
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'vidik-tenant-context-required';
  END IF;
  IF p_payload IS NULL OR p_compressed_sha256 IS NULL
     OR encode(public.digest(p_payload, 'sha256'), 'hex') <> p_compressed_sha256 THEN
    RAISE EXCEPTION 'vidik-snapshot-payload-hash-mismatch';
  END IF;

  SELECT compressed_sha256 INTO v_existing_hash
    FROM public.vidik_source_snapshot_payloads
   WHERE tenant_id = v_tenant_id AND snapshot_id = p_snapshot_id;
  IF FOUND THEN
    IF v_existing_hash <> p_compressed_sha256 THEN
      RAISE EXCEPTION 'vidik-snapshot-idempotency-conflict';
    END IF;
    RETURN true;
  END IF;

  v_size := octet_length(p_payload);
  INSERT INTO public.vidik_tenant_snapshot_usage (tenant_id)
  VALUES (v_tenant_id) ON CONFLICT (tenant_id) DO NOTHING;

  UPDATE public.vidik_tenant_snapshot_usage
     SET used_bytes = used_bytes + v_size, updated_at = now()
   WHERE tenant_id = v_tenant_id
     AND v_size <= max_snapshot_bytes
     AND used_bytes + v_size <= max_bytes;

  IF NOT FOUND THEN
    UPDATE public.vidik_source_snapshots
       SET payload_state = 'metadata-only'
     WHERE tenant_id = v_tenant_id AND id = p_snapshot_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'vidik-source-snapshot-not-found'; END IF;
    RETURN false;
  END IF;

  INSERT INTO public.vidik_source_snapshot_payloads
    (tenant_id, snapshot_id, compressed_payload, compressed_sha256)
  VALUES (v_tenant_id, p_snapshot_id, p_payload, p_compressed_sha256);

  UPDATE public.vidik_source_snapshots
     SET payload_state = 'compressed'
   WHERE tenant_id = v_tenant_id AND id = p_snapshot_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'vidik-source-snapshot-not-found'; END IF;
  RETURN true;
END;
$$;

-- Keep quota accounting correct when retention deletes payloads.
CREATE OR REPLACE FUNCTION vidik_release_source_snapshot_payload_quota()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  UPDATE public.vidik_tenant_snapshot_usage
     SET used_bytes = GREATEST(0, used_bytes - OLD.compressed_bytes),
         updated_at = now()
   WHERE tenant_id = OLD.tenant_id;
  UPDATE public.vidik_source_snapshots
     SET payload_state = 'metadata-only'
   WHERE tenant_id = OLD.tenant_id AND id = OLD.snapshot_id;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS vidik_snapshot_payload_quota_release ON public.vidik_source_snapshot_payloads;
CREATE TRIGGER vidik_snapshot_payload_quota_release
AFTER DELETE ON public.vidik_source_snapshot_payloads
FOR EACH ROW EXECUTE FUNCTION vidik_release_source_snapshot_payload_quota();

REVOKE ALL ON FUNCTION public.vidik_store_source_snapshot_payload(uuid, bytea, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.vidik_release_source_snapshot_payload_quota() FROM PUBLIC;
