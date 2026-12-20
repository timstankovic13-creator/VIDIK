-- Add the official DEWR apprenticeship programme page to the governed source catalogue.
-- The page is public HTML, not an API. It is restricted to programme discovery leads.
-- DEWR website content is CC BY 4.0 except third-party material, marks and stated exclusions.
INSERT INTO public.vidik_source_catalogue
  (source_id, provider, jurisdiction, domain, capability_classes, access_method, endpoint_origin,
   query_templates, supported_formats, license, adapter_version, auth_requirement, auth_reference,
   rate_limit_min_interval_ms, concurrency_group, retry_after_policy, enabled)
VALUES
  ('au-dewr-apprenticeship-support',
   'Australian Government Department of Employment and Workplace Relations',
   'AU',
   'intervention-universe',
   ARRAY['intervention-universe'],
   'official-html-programme-page',
   'https://www.dewr.gov.au',
   '{"queryLimit":1,"sourceRole":"programme-lead-only","contentType":"text/html"}'::jsonb,
   ARRAY['html'],
   'CC BY 4.0 (DEWR website content; third-party material and marks excluded)',
   '1',
   'public',
   NULL,
   2000,
   'dewr-apprenticeships',
   'respect',
   true)
ON CONFLICT (source_id) DO UPDATE SET
  provider = EXCLUDED.provider,
  jurisdiction = EXCLUDED.jurisdiction,
  domain = EXCLUDED.domain,
  capability_classes = EXCLUDED.capability_classes,
  access_method = EXCLUDED.access_method,
  endpoint_origin = EXCLUDED.endpoint_origin,
  query_templates = EXCLUDED.query_templates,
  supported_formats = EXCLUDED.supported_formats,
  license = EXCLUDED.license,
  adapter_version = EXCLUDED.adapter_version,
  auth_requirement = EXCLUDED.auth_requirement,
  auth_reference = EXCLUDED.auth_reference,
  rate_limit_min_interval_ms = EXCLUDED.rate_limit_min_interval_ms,
  concurrency_group = EXCLUDED.concurrency_group,
  retry_after_policy = EXCLUDED.retry_after_policy,
  enabled = EXCLUDED.enabled,
  updated_at = now();
