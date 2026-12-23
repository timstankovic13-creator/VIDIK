-- Register GDELT as a bounded public-web discovery source.
-- The adapter retains article metadata and HTTPS references only; article content and
-- causal effects remain outside VIDIK's evidence store and must be evaluated separately.
INSERT INTO public.vidik_source_catalogue
  (source_id, provider, jurisdiction, domain, capability_classes, access_method, endpoint_origin,
   query_templates, supported_formats, license, adapter_version, auth_requirement, auth_reference,
   rate_limit_min_interval_ms, concurrency_group, retry_after_policy, enabled)
VALUES
  ('gdelt-doc-search',
   'GDELT DOC 2.0',
   'international',
   'intervention-universe',
   ARRAY['intervention-universe'],
   'public-news-search-api',
   'https://api.gdeltproject.org',
   '{"queryLimit":2,"sourceRole":"public-web-news-discovery","mode":"ArtList","format":"json","timespan":"3m","maxRecords":25}'::jsonb,
   ARRAY['json'],
   'Article metadata only; attribute GDELT; article content remains subject to publisher terms; no full text retained',
   '1',
   'public',
   NULL,
   5000,
   'gdelt-doc-search',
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
