-- Add The Experiment Society's public civic-experiment registry as a governed,
-- structured discovery source. Records remain potential leads until primary reports
-- are independently checked; this source does not satisfy independent-family thresholds.
INSERT INTO public.vidik_source_catalogue
  (source_id, provider, jurisdiction, domain, capability_classes, access_method, endpoint_origin,
   query_templates, supported_formats, license, adapter_version, auth_requirement, auth_reference,
   rate_limit_min_interval_ms, concurrency_group, retry_after_policy, enabled)
VALUES
  ('civic-experiment-registry',
   'The Experiment Society Public Registry of Civic Experiments',
   'international',
   'causal-evidence',
   ARRAY['causal-evidence','civic-policy-experiments'],
   'public-json-experiment-registry',
   'https://www.experimentsociety.org',
   '{"queryLimit":1,"responsePath":"data","recordLimit":1000,"leadOnly":true,"independentFamilyCredit":false}'::jsonb,
   ARRAY['json'],
   'CC BY 4.0; attribute The Experiment Society and link to the Public Registry',
   '1',
   'public',
   NULL,
   1500,
   'experiment-society-registry',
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

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.vidik_source_catalogue
    WHERE source_id = 'civic-experiment-registry'
      AND endpoint_origin = 'https://www.experimentsociety.org'
      AND rate_limit_min_interval_ms = 1500
      AND supported_formats = ARRAY['json']::text[]
      AND license LIKE 'CC BY 4.0%'
      AND enabled = true
  ) THEN
    RAISE EXCEPTION 'civic-experiment-registry-runtime-catalogue-contract-missing';
  END IF;
END $$;
