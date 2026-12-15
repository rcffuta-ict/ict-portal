-- ============================================================================
-- Custom registration form answers, atomic option quotas, and per-event admins.
--
-- 1. event_registrations.custom_answers: JSONB map of custom field id -> answer
--    (string, number, or JSON array of selected option labels).
-- 2. event_admins: chosen active-tenure Excos/leaders granted admin access to a
--    specific event (read/check-in/form edits) without needing unit/level ownership.
-- 3. register_event_checked(): serializes concurrent registrations per event with
--    an advisory lock so total capacity and per-option quotas cannot be exceeded.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Custom answers column on event_registrations
-- ----------------------------------------------------------------------------
ALTER TABLE public.event_registrations
    ADD COLUMN IF NOT EXISTS custom_answers jsonb NOT NULL DEFAULT '{}'::jsonb;

-- ----------------------------------------------------------------------------
-- 2. Chosen event admins
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.event_admins (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id    uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
    profile_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    granted_by  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    granted_at  timestamp with time zone NOT NULL DEFAULT now(),
    revoked_at  timestamp with time zone,
    revoked_by  uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

COMMENT ON TABLE public.event_admins IS
    'Chosen leaders granted admin access to a specific event. Revoked rows are kept as history.';

CREATE UNIQUE INDEX IF NOT EXISTS event_admins_one_live_grant
    ON public.event_admins (event_id, profile_id)
    WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS event_admins_profile_idx
    ON public.event_admins (profile_id)
    WHERE revoked_at IS NULL;

ALTER TABLE public.event_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_admins FORCE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 3. Atomic quota-checked registration helper
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.register_event_checked(
    p_event_id uuid,
    p_row jsonb,
    p_option_limits jsonb DEFAULT '[]'::jsonb,
    p_capacity integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_email text;
    v_existing uuid;
    v_total integer;
    v_item jsonb;
    v_field_id text;
    v_option text;
    v_quota integer;
    v_count integer;
    v_id uuid;
    v_first_name text;
    v_last_name text;
BEGIN
    -- Serialize registrations for the same event for the duration of this transaction.
    PERFORM pg_advisory_xact_lock(hashtext(p_event_id::text));

    v_email := NULLIF(btrim(p_row->>'email'), '');
    IF v_email IS NOT NULL THEN
        SELECT id INTO v_existing
        FROM public.event_registrations
        WHERE event_id = p_event_id
          AND lower(email) = lower(v_email)
        LIMIT 1;

        IF v_existing IS NOT NULL THEN
            RETURN jsonb_build_object(
                'ok', false,
                'code', 'DUPLICATE_EMAIL',
                'error', 'You are already registered for this event'
            );
        END IF;
    END IF;

    IF p_capacity IS NOT NULL AND p_capacity > 0 THEN
        SELECT count(*) INTO v_total
        FROM public.event_registrations
        WHERE event_id = p_event_id;

        IF v_total >= p_capacity THEN
            RETURN jsonb_build_object(
                'ok', false,
                'code', 'EVENT_FULL',
                'error', 'Registration for this event is full.'
            );
        END IF;
    END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_option_limits, '[]'::jsonb))
    LOOP
        v_field_id := v_item->>'fieldId';
        v_option := v_item->>'option';
        v_quota := NULLIF(v_item->>'quota', '')::integer;

        IF v_field_id IS NOT NULL AND v_option IS NOT NULL AND v_quota IS NOT NULL AND v_quota > 0 THEN
            SELECT count(*) INTO v_count
            FROM public.event_registrations
            WHERE event_id = p_event_id
              AND (
                  custom_answers->>v_field_id = v_option
                  OR (
                      jsonb_typeof(custom_answers->v_field_id) = 'array'
                      AND (custom_answers->v_field_id) ? v_option
                  )
              );

            IF v_count >= v_quota THEN
                RETURN jsonb_build_object(
                    'ok', false,
                    'code', 'QUOTA_EXCEEDED',
                    'fieldId', v_field_id,
                    'option', v_option,
                    'error', format('"%s" is now full. Please choose another option.', v_option)
                );
            END IF;
        END IF;
    END LOOP;

    INSERT INTO public.event_registrations (
        event_id,
        first_name,
        last_name,
        email,
        phone_number,
        gender,
        level,
        department,
        matric_number,
        is_rcf_member,
        custom_answers
    )
    VALUES (
        p_event_id,
        COALESCE(NULLIF(btrim(p_row->>'first_name'), ''), ''),
        COALESCE(NULLIF(btrim(p_row->>'last_name'), ''), ''),
        v_email,
        NULLIF(btrim(p_row->>'phone_number'), ''),
        NULLIF(btrim(p_row->>'gender'), ''),
        NULLIF(btrim(p_row->>'level'), ''),
        NULLIF(btrim(p_row->>'department'), ''),
        NULLIF(btrim(p_row->>'matric_number'), ''),
        COALESCE((p_row->>'is_rcf_member')::boolean, false),
        COALESCE(p_row->'custom_answers', '{}'::jsonb)
    )
    RETURNING id, first_name, last_name INTO v_id, v_first_name, v_last_name;

    RETURN jsonb_build_object(
        'ok', true,
        'id', v_id,
        'first_name', v_first_name,
        'last_name', v_last_name
    );
EXCEPTION
    WHEN unique_violation THEN
        IF SQLERRM LIKE '%unique_event_email%' THEN
            RETURN jsonb_build_object(
                'ok', false,
                'code', 'DUPLICATE_EMAIL',
                'error', 'You are already registered for this event'
            );
        END IF;
        RETURN jsonb_build_object(
            'ok', false,
            'code', 'DUPLICATE_PHONE',
            'error', 'That phone number is already registered for this event.'
        );
END;
$$;

REVOKE ALL ON FUNCTION public.register_event_checked(uuid, jsonb, jsonb, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_event_checked(uuid, jsonb, jsonb, integer) TO service_role;

COMMIT;
