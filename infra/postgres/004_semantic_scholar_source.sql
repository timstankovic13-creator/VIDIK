-- Add Semantic Scholar as a public, rate-limited research discovery source.
-- API credentials are optional and must remain in server-managed environment configuration.
INSERT INTO public.vidik_source_catalogue
  (source_id, provider, jurisdiction, domain, capability_classes, access_method, endpoint_origin,
   query_templates, supported_formats, license, adapter_version, auth_requirement, auth_reference,
   rate_limit_min_interval_ms, concurrency_group, retry_after_policy, enabled)
VALUES
  ('semantic-scholar-papers', 'Semantic Scholar Academic Graph', 'international', 'causal-evidence',
   ARRAY['causal-evidence'], 'paper-search-api', 'https://api.semanticscholar.org',
   '{}'::jsonb, ARRAY['json'], 'Default API terms are non-commercial; disabled pending expanded commercial license', '1', 'public', NULL, 1000, 'semantic-scholar', 'respect', false)
ON CONFLICT (source_id) DO UPDATE SET
  provider = EXCLUDED.provider,
  jurisdiction = EXCLUDED.jurisdiction,
  domain = EXCLUDED.domain,
  capability_classes = EXCLUDED.capability_classes,
  access_method = EXCLUDED.access_method,
  endpoint_origin = EXCLUDED.endpoint_origin,
  license = EXCLUDED.license,
  rate_limit_min_interval_ms = EXCLUDED.rate_limit_min_interval_ms,
  concurrency_group = EXCLUDED.concurrency_group,
  retry_after_policy = EXCLUDED.retry_after_policy,
  enabled = EXCLUDED.enabled,
  updated_at = now();
