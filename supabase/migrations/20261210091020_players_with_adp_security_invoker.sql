-- players_with_adp was created without security_invoker, so it ran with the
-- view owner's rights and ignored RLS on players/player_adp/draft_players.
-- anon holds SELECT on it via Supabase's default privileges, which let
-- signed-out callers read it through the REST API (advisor:
-- security_definer_view). All three underlying tables already have
-- `SELECT TO authenticated USING (true)` policies, so signed-in reads are
-- unchanged; anon now gets no rows. See #38.

ALTER VIEW public.players_with_adp SET (security_invoker = true);
