-- draft_players_write let any signed-in user insert, update or delete
-- draft_players rows (e.g. mark any player drafted), and let an owner's call
-- to delete_draft (SECURITY INVOKER) wipe a draft's draft_players even though
-- RLS kept the draft and picks. Owner picks go through submit_draft_pick
-- (SECURITY DEFINER), and the only app write is the commissioner-gated
-- DELETE pick route, so limit writes to the commissioner, like player_adp.
-- See #37.

DROP POLICY draft_players_write ON public.draft_players;

CREATE POLICY draft_players_write ON public.draft_players FOR ALL
  TO authenticated USING (public.is_commissioner()) WITH CHECK (public.is_commissioner());
