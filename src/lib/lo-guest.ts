/**
 * GUEST TRACKING FOR THE LO! APP — deliberately not authentication.
 *
 * Visitors who are not yet registered on the fellowship `profiles` roster can still
 * submit up to `guest_post_limit` (default 5) testimonies from a device before being
 * asked to register through their Level Coordinator.
 *
 * Mirrors `src/lib/lo-member.ts`: an opaque random token lives in an httpOnly cookie
 * (`lo-guest`), only its sha256 hash is persisted in `lo_guest_links`, and the server
 * enforces the post limit on every submission.
 *
 * Server-only — reads cookies and uses the service-role client; never import into a
 * client component.
 */
import { cookies, headers } from "next/headers";
import { createHash, randomBytes } from "crypto";
import { db } from "@/lib/db";

export const LO_GUEST_COOKIE = "lo-guest";
export const DEFAULT_GUEST_POST_LIMIT = 5;

const GUEST_COOKIE_TTL_DAYS = 365;

export interface LoGuestStatus {
    guestLinkId: string | null;
    postCount: number;
    postsRemaining: number;
    limit: number;
    isRestricted: boolean;
}

function sha256(value: string): string {
    return createHash("sha256").update(value).digest("hex");
}

function cookieOptions() {
    return {
        path: "/",
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax" as const,
        maxAge: GUEST_COOKIE_TTL_DAYS * 24 * 60 * 60,
    };
}

/**
 * Read the configurable guest testimony limit from `testimony_settings`.
 * Falls back to `DEFAULT_GUEST_POST_LIMIT` (5) if unset or unavailable.
 */
export async function getGuestPostLimit(): Promise<number> {
    try {
        const { data, error } = await db
            .from("testimony_settings")
            .select("guest_post_limit")
            .eq("id", true)
            .maybeSingle();

        if (error || !data || typeof data.guest_post_limit !== "number") {
            return DEFAULT_GUEST_POST_LIMIT;
        }
        return Math.max(0, data.guest_post_limit);
    } catch {
        return DEFAULT_GUEST_POST_LIMIT;
    }
}

interface GuestLinkRow {
    id: string;
    post_count: number;
}

async function findGuestLinkByToken(token: string): Promise<GuestLinkRow | null> {
    const { data, error } = await db
        .from("lo_guest_links")
        .select("id, post_count")
        .eq("token_hash", sha256(token))
        .maybeSingle();

    if (error || !data) return null;
    return {
        id: data.id as string,
        post_count: Number(data.post_count) || 0,
    };
}

/** Fast lookup of the current visitor's `lo_guest_links.id`, if they have posted before. */
export async function getGuestLinkId(): Promise<string | null> {
    const cookieStore = await cookies();
    const token = cookieStore.get(LO_GUEST_COOKIE)?.value;
    if (!token) return null;

    const row = await findGuestLinkByToken(token);
    return row?.id ?? null;
}

/**
 * Read-only guest quota status for the composer UI. Does NOT create a DB row or
 * set a cookie for passive readers who haven't submitted anything yet.
 */
export async function getGuestStatus(): Promise<LoGuestStatus> {
    const [cookieStore, limit] = await Promise.all([cookies(), getGuestPostLimit()]);
    const token = cookieStore.get(LO_GUEST_COOKIE)?.value;

    if (!token) {
        return {
            guestLinkId: null,
            postCount: 0,
            postsRemaining: limit,
            limit,
            isRestricted: limit <= 0,
        };
    }

    const row = await findGuestLinkByToken(token);
    if (!row) {
        return {
            guestLinkId: null,
            postCount: 0,
            postsRemaining: limit,
            limit,
            isRestricted: limit <= 0,
        };
    }

    const postsRemaining = Math.max(0, limit - row.post_count);
    return {
        guestLinkId: row.id,
        postCount: row.post_count,
        postsRemaining,
        limit,
        isRestricted: row.post_count >= limit,
    };
}

/**
 * Look up or create the `lo_guest_links` record when a guest submits a testimony.
 */
export async function getOrCreateGuestLink(): Promise<LoGuestStatus> {
    const [cookieStore, limit] = await Promise.all([cookies(), getGuestPostLimit()]);
    const existingToken = cookieStore.get(LO_GUEST_COOKIE)?.value;

    if (existingToken) {
        const existing = await findGuestLinkByToken(existingToken);
        if (existing) {
            const postsRemaining = Math.max(0, limit - existing.post_count);
            return {
                guestLinkId: existing.id,
                postCount: existing.post_count,
                postsRemaining,
                limit,
                isRestricted: existing.post_count >= limit,
            };
        }
    }

    const token = randomBytes(32).toString("hex");
    const headerList = await headers();

    const { data, error } = await db
        .from("lo_guest_links")
        .insert({
            token_hash: sha256(token),
            post_count: 0,
            user_agent: headerList.get("user-agent"),
        })
        .select("id, post_count")
        .single();

    if (error || !data) {
        throw new Error("We couldn't start your guest session. Please try again.");
    }

    cookieStore.set(LO_GUEST_COOKIE, token, cookieOptions());

    return {
        guestLinkId: data.id as string,
        postCount: 0,
        postsRemaining: limit,
        limit,
        isRestricted: limit <= 0,
    };
}

/** Increment the guest link's submitted post count after a testimony is saved. */
export async function incrementGuestPostCount(
    guestLinkId: string,
    previousPostCount: number,
): Promise<number> {
    const nextCount = previousPostCount + 1;
    const { error } = await db
        .from("lo_guest_links")
        .update({
            post_count: nextCount,
            last_post_at: new Date().toISOString(),
        })
        .eq("id", guestLinkId);

    if (error) {
        console.error("lo-guest: failed to increment post_count", error);
        return previousPostCount;
    }

    return nextCount;
}
