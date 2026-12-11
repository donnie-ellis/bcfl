-- submit_draft_pick never checked picks.is_picked, so a pick that was
-- already made could be re-submitted with a different player, leaving the
-- original player marked picked in draft_players but on no roster. Reject
-- it for everyone: the commissioner corrects a pick by clearing it first
-- (DELETE /api/db/draft/[draftId]/pick frees the player), then setting it.
-- The body is otherwise unchanged from
-- 20261211131952_submit_draft_pick_records_caller.sql. See #36.

CREATE OR REPLACE FUNCTION public.submit_draft_pick(
    p_draft_id integer,
    p_pick_id integer,
    p_player_id integer
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_pick RECORD;
    v_next_pick INTEGER;
    v_result JSONB;
    v_total_picks INTEGER;
    v_picked_count INTEGER;
BEGIN
    SELECT p.*, d.current_pick, d.total_picks
    INTO v_pick
    FROM picks p
    JOIN drafts d ON p.draft_id = d.id
    WHERE p.id = p_pick_id AND p.draft_id = p_draft_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pick not found';
    END IF;

    IF NOT (
        public.is_commissioner()
        OR EXISTS (SELECT 1 FROM team_members tm WHERE tm.team_id = v_pick.team_id AND tm.user_id = auth.uid())
    ) THEN
        RAISE EXCEPTION 'Not authorized to make this pick';
    END IF;

    IF v_pick.is_picked THEN
        RAISE EXCEPTION 'Pick has already been made';
    END IF;

    UPDATE picks
    SET player_id = p_player_id, is_picked = true, picked_by = auth.uid()
    WHERE id = p_pick_id AND draft_id = p_draft_id;

    INSERT INTO draft_players (draft_id, player_id, is_picked)
    VALUES (p_draft_id, p_player_id, true)
    ON CONFLICT (draft_id, player_id)
    DO UPDATE SET is_picked = true;

    IF v_pick.total_pick_number = v_pick.current_pick THEN
        SELECT MIN(total_pick_number)
        INTO v_next_pick
        FROM picks
        WHERE draft_id = p_draft_id
          AND is_picked = false
          AND total_pick_number > v_pick.current_pick;

        IF v_next_pick IS NULL THEN
            v_next_pick := v_pick.total_picks + 1;
        END IF;

        UPDATE drafts
        SET current_pick = v_next_pick
        WHERE id = p_draft_id;
    END IF;

    SELECT total_picks, COUNT(*) FILTER (WHERE is_picked = true)
    INTO v_total_picks, v_picked_count
    FROM drafts d
    JOIN picks p ON d.id = p.draft_id
    WHERE d.id = p_draft_id
    GROUP BY d.id, d.total_picks;

    IF v_picked_count = v_total_picks THEN
        UPDATE drafts
        SET status = 'completed'
        WHERE id = p_draft_id;
    END IF;

    v_result := jsonb_build_object(
        'success', true,
        'message', 'Pick submitted successfully'
    );

    RETURN v_result;
EXCEPTION
    WHEN OTHERS THEN
        v_result := jsonb_build_object(
            'success', false,
            'message', 'Failed to submit pick: ' || SQLERRM
        );
        RETURN v_result;
END;
$$;
