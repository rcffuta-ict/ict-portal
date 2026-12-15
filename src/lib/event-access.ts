/**
 * Who may do what with an event. Server-only: reads the session.
 *
 *   CREATE / ASSIGN       — the System Admin only (create events, change slug, assign unit/level/event_admins).
 *   OPEN its console      — the System Admin, both Vice Presidents (CENTRAL), the President,
 *                           the assigned unit's leadership (EXCO:<unit>), the assigned level's
 *                           Coordinators (LEVEL:<scope> or LEVEL:all), or chosen Event Admins
 *                           (`event_admins` for this event, active tenure leaders with active login).
 *   EDIT DETAILS / FORM   — everyone above minus the President, who views only.
 *   ACT (door check-in)   — everyone above minus the President.
 */
import { db } from "@/lib/db";
import { getCurrentContext } from "@/lib/access-control";
import type { ProfileContext } from "@/lib/auth/profile-context";
import { getEventLevelScope, getEventUnitSlug } from "@/lib/event-utils";

export interface EventAccess {
    /** May open the admin console: registrants, stats, questions. */
    read: boolean;
    /** May act in it (check-in). Never the President. */
    write: boolean;
    /** May edit event details and registration form (/events/[slug]/edit). Never the President. */
    editForm: boolean;
    /** May create events, change slug, and assign organizers/event admins (System Admin). */
    manage: boolean;
}

export const NO_EVENT_ACCESS: EventAccess = {
    read: false,
    write: false,
    editForm: false,
    manage: false,
};

function holds(ctx: ProfileContext, tag: string, scope?: string): boolean {
    return (ctx.leadership ?? []).some((l) =>
        (l.privileges ?? []).some((p) => p.tag === tag && (scope === undefined || p.scope === scope)),
    );
}

/**
 * A level-run event is accessible to that level's Coordinators (`LEVEL:<scope>`) as well
 * as 500 Level / unscoped Coordinators (`LEVEL:all` or `scope === null`), matching
 * `canManageLevel()` in src/lib/access-control.ts.
 */
function holdsLevel(ctx: ProfileContext, levelScope: string): boolean {
    const target = levelScope.toLowerCase();
    return (ctx.leadership ?? []).some((l) =>
        (l.privileges ?? []).some(
            (p) =>
                p.tag === "LEVEL"
                && (p.scope == null
                    || p.scope.toLowerCase() === "all"
                    || p.scope.toLowerCase() === target),
        ),
    );
}

/**
 * Chosen per-event admins (`event_admins`): only active-tenure leaders who currently
 * hold an active `profile_login` count, mirroring `isActiveLoAdmin` in src/lib/lo-admin.ts.
 */
async function isActiveEventAdmin(ctx: ProfileContext, eventId: string): Promise<boolean> {
    if (!ctx.leadership.length) return false;

    const [grant, login] = await Promise.all([
        db
            .from("event_admins")
            .select("id")
            .eq("event_id", eventId)
            .eq("profile_id", ctx.profile.id)
            .is("revoked_at", null)
            .maybeSingle(),
        db
            .from("profile_login")
            .select("id")
            .eq("profile_id", ctx.profile.id)
            .eq("is_active", true)
            .maybeSingle(),
    ]);

    if (grant.error) console.error("event_admins lookup failed:", grant.error.message);
    return !!grant.data && !!login.data;
}

/** Access for the current session to an event with this `config` (and optional `eventId`). */
export async function eventAccessFor(
    config: Record<string, unknown> | null | undefined,
    eventId?: string | null,
): Promise<EventAccess & { ctx: ProfileContext | null }> {
    const ctx = await getCurrentContext();
    if (!ctx) return { ...NO_EVENT_ACCESS, ctx: null };

    const unit = getEventUnitSlug(config);
    const level = getEventLevelScope(config);
    let read = ctx.isSysAdmin
        || ctx.isPresident
        || holds(ctx, "CENTRAL")
        || (!!unit && holds(ctx, "EXCO", unit))
        || (!!level && holdsLevel(ctx, level));

    if (!read && eventId) {
        read = await isActiveEventAdmin(ctx, eventId);
    }

    return {
        read,
        write: read && !ctx.isPresident,
        editForm: read && !ctx.isPresident,
        manage: ctx.isSysAdmin && !ctx.isPresident,
        ctx,
    };
}

/** Whether the session may create events (no event needed to answer it). */
export async function canManageEvents(): Promise<boolean> {
    const ctx = await getCurrentContext();
    return !!ctx?.isSysAdmin && !ctx.isPresident;
}
