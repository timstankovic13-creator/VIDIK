-- Keep PostgreSQL runtime eligibility aligned with the governed application registry.
-- Campbell remains discoverable in catalogue documentation, but is not a runtime source
-- until a stable retrieval contract and per-record reuse rights are verified.
UPDATE public.vidik_source_catalogue
SET enabled = false,
    catalogue_version = catalogue_version + 1,
    updated_at = now()
WHERE source_id IN ('campbell-evidence', 'campbell-crime-justice');
