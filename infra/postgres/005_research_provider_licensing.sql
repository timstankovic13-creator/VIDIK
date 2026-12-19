-- Record commercial reuse constraints and enforce OpenAIRE's public unauthenticated request limit.
UPDATE public.vidik_source_catalogue
   SET license = 'CC0 bibliographic metadata; abstracts remain publisher/author copyrighted',
       updated_at = now()
 WHERE source_id = 'crossref-works';

UPDATE public.vidik_source_catalogue
   SET license = 'CC-BY OpenAIRE metadata; attribution required; raw graph data must not be redistributed',
       rate_limit_min_interval_ms = 60000,
       updated_at = now()
 WHERE source_id = 'openaire-graph';
