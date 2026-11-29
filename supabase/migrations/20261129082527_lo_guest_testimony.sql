-- ============================================================================
-- Guest testimonies for Lo! App.
--
-- Allows unregistered visitors to submit up to `guest_post_limit` (default 5)
-- testimonies from a device before being required to register via their Level
-- Coordinator. All guest testimonies enter the same moderation queue as member
-- testimonies (`status = 'pending'`) and carry `is_guest = true` so moderators
-- and readers see the Guest badge.
-- ============================================================================

BEGIN;

-- 1. Device-scoped guest counters (mirrors lo_member_links token hashing)
CREATE TABLE IF NOT EXISTS public.lo_guest_links (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    token_hash   text NOT NULL UNIQUE,
    post_count   integer NOT NULL DEFAULT 0 CHECK (post_count >= 0),
    user_agent   text,
    created_at   timestamp with time zone NOT NULL DEFAULT now(),
    last_post_at timestamp with time zone
);

COMMENT ON TABLE public.lo_guest_links IS
    'Device tokens for unregistered Lo! visitors. post_count is server-enforced against testimony_settings.guest_post_limit.';

CREATE INDEX IF NOT EXISTS lo_guest_links_token_hash_idx
    ON public.lo_guest_links (token_hash);

ALTER TABLE public.lo_guest_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lo_guest_links FORCE ROW LEVEL SECURITY;

-- 2. Track guest authorship on testimonies
ALTER TABLE public.testimonies
    ADD COLUMN IF NOT EXISTS is_guest      boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS guest_link_id uuid REFERENCES public.lo_guest_links(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS testimonies_guest_link_idx
    ON public.testimonies (guest_link_id)
    WHERE guest_link_id IS NOT NULL;

-- 3. Secondary configurable guest post limit on testimony_settings
ALTER TABLE public.testimony_settings
    ADD COLUMN IF NOT EXISTS guest_post_limit integer NOT NULL DEFAULT 5;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'testimony_settings_guest_post_limit_check'
    ) THEN
        ALTER TABLE public.testimony_settings
            ADD CONSTRAINT testimony_settings_guest_post_limit_check
            CHECK (guest_post_limit >= 0 AND guest_post_limit <= 100);
    END IF;
END $$;

COMMIT;
