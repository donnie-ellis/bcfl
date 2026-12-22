-- Publish drafts to Realtime so every draft screen sees status and
-- current_pick changes (pause, completion) as they happen (#31).
-- drafts_select already lets any authenticated user read drafts, so
-- Realtime's RLS check passes for every signed-in viewer.
ALTER PUBLICATION supabase_realtime ADD TABLE public.drafts;
