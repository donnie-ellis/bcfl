-- submit_draft_pick is SECURITY DEFINER and wrote picks.picked_by straight
-- from the caller-supplied p_picked_by, so an owner could record their pick
-- as made by someone else. Drop that parameter and record the session's
-- auth.uid() instead. The body is otherwise unchanged from
-- 20260823180000_enable_rls.sql. See #35.

DROP FUNCTION public.submit_draft_pick(integer, integer, integer, uuid);

CREATE FUNCTION public.submit_draft_pick(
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

GRANT EXECUTE ON FUNCTION public.submit_draft_pick(integer, integer, integer) TO authenticated, service_role;
