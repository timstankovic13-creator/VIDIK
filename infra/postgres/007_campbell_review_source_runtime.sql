-- Govern Campbell's HTML review-search adapter in the runtime source catalogue.
-- The provider returns public HTML search results and is deliberately rate limited.
UPDATE public.vidik_source_catalogue
SET license = 'CC BY 4.0 for Campbell Systematic Reviews; attribution and source link required',
    supported_formats = ARRAY['json','html']::text[],
    rate_limit_min_interval_ms = 1500,
    adapter_version = '2',
    updated_at = now()
WHERE source_id = 'campbell-evidence';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.vidik_source_catalogue
    WHERE source_id = 'campbell-evidence'
      AND rate_limit_min_interval_ms = 1500
      AND 'html' = ANY(supported_formats)
      AND license LIKE 'CC BY 4.0%'
  ) THEN
    RAISE EXCEPTION 'campbell-evidence-runtime-catalogue-contract-missing';
  END IF;
END $$;
