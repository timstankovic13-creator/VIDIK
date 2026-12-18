-- Keep the persisted catalogue contract aligned with the stable OpenAIRE Graph v3 endpoint.
UPDATE public.vidik_source_catalogue
SET access_method = 'graph-v3-parameter-search-api',
    catalogue_version = catalogue_version + 1,
    updated_at = now()
WHERE source_id = 'openaire-graph'
  AND access_method IS DISTINCT FROM 'graph-v3-parameter-search-api';
