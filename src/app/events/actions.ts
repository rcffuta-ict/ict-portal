/* eslint-disable @typescript-eslint/no-explicit-any */
'use server'

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { parseGender } from "@/lib/gender";
import { requiredTestEmailDomain, testEmailError } from "@/lib/env";
import { canManageEvents, eventAccessFor, NO_EVENT_ACCESS, type EventAccess } from "@/lib/event-access";
import { recogniseEventMember } from "@/lib/event-member";
import { getSessionProfileId } from "@/lib/auth/session";
import {
    formatEventDateTime,
    getEventLevelScope,
    getEventRegistrationWindowState,
    getEventUnitSlug,
    getRegistrationConfig,
    isBuiltInFieldRequired,
    isOptionFieldType,
    parseEventDate,
    type CustomField,
} from "@/lib/event-utils";
import { LEVEL_SCOPE_TOKENS } from "@/lib/modules";
import { getCurrentContext } from "@/lib/access-control";

const RESERVED_SLUGS = new Set(["new"]);
const PHONE_REGEX = /^[0-9+\-\s()]{7,20}$/;

export interface EventAdminCandidate {
    profileId: string;
    name: string;
    email: string | null;
    offices: string;
    hasLogin: boolean;
}

function normalizeSlug(raw: string): string {
    return raw
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/(^-|-$)/g, "");
}

/**
 * Validate and normalize `events.config`:
 *  - organizer (`unit` OR `level`, never both)
 *  - sanitized `registration` settings (custom fields, quotas, capacity, open/close window)
 */
async function checkedConfig(
    config: Record<string, unknown> | null | undefined,
    isExclusive: boolean,
): Promise<{ config: Record<string, unknown> } | { error: string }> {
    const unit = typeof config?.unit === "string" ? config.unit.trim() : "";
    const level = typeof config?.level === "string" ? config.level.trim().toLowerCase() : "";

    if (unit && level) {
        return { error: "An event can be run by a unit or a level, not both." };
    }

    const rest: Record<string, unknown> = { ...(config ?? {}) };
    delete rest.unit;
    delete rest.level;

    if (unit) {
        const { data } = await db.from("units").select("slug").eq("slug", unit).maybeSingle();
        if (!data) return { error: "That unit doesn't exist." };
        rest.unit = unit;
    } else if (level) {
        if (!(LEVEL_SCOPE_TOKENS as readonly string[]).includes(level)) {
            return { error: "That level doesn't exist." };
        }
        rest.level = level;
    }

    if (rest.registration !== undefined) {
        const reg = getRegistrationConfig({ registration: rest.registration as Record<string, unknown> });

        if (reg.opensAt && reg.closesAt) {
            const opens = parseEventDate(reg.opensAt);
            const closes = parseEventDate(reg.closesAt);
            if (opens && closes && closes.getTime() <= opens.getTime()) {
                return { error: "Registration close time must be after the open time." };
            }
        }

        const fields = !isExclusive && !reg.fields.includes("phone")
            ? [...reg.fields, "phone"]
            : reg.fields;

        rest.registration = {
            ...reg,
            fields,
        };
    }

    return { config: rest };
}

async function activeTenureId(): Promise<string | null> {
    const { data } = await db.from("tenures").select("id").eq("is_active", true).maybeSingle();
    return (data?.id as string | undefined) ?? null;
}

/**
 * Sync the chosen Event Admins (`event_admins`) for an event. System Admin only.
 * Only active-tenure leaders with an active `profile_login` may be assigned.
 */
async function syncEventAdmins(
    eventId: string,
    desiredIds: string[],
    actorId: string,
): Promise<{ error?: string }> {
    const uniqueDesired = Array.from(new Set(desiredIds.map((id) => id.trim()).filter(Boolean)));

    const { data: currentRows, error: currentError } = await db
        .from("event_admins")
        .select("id, profile_id")
        .eq("event_id", eventId)
        .is("revoked_at", null);
    if (currentError) return { error: currentError.message };

    const currentIds = new Set((currentRows ?? []).map((r) => r.profile_id as string));

    // Only validate newly added IDs so existing rows aren't blocked if a tenure just rolled over.
    const toAdd = uniqueDesired.filter((id) => !currentIds.has(id));
    if (toAdd.length > 0) {
        const tenureId = await activeTenureId();
        if (!tenureId) {
            return { error: "There is no active tenure, so leaders can't be assigned as event admins." };
        }

        const [{ data: leadershipRows, error: lErr }, { data: loginRows, error: pErr }] = await Promise.all([
            db
                .from("leadership")
                .select("profile_id")
                .eq("tenure_id", tenureId)
                .is("ended_at", null)
                .in("profile_id", toAdd),
            db
                .from("profile_login")
                .select("profile_id")
                .eq("is_active", true)
                .in("profile_id", toAdd),
        ]);
        if (lErr || pErr) return { error: (lErr ?? pErr)!.message };

        const activeLeaders = new Set((leadershipRows ?? []).map((r) => r.profile_id as string));
        const activeLogins = new Set((loginRows ?? []).map((r) => r.profile_id as string));

        for (const id of toAdd) {
            if (!activeLeaders.has(id) || !activeLogins.has(id)) {
                return {
                    error: "Only active-tenure Excos/leaders with a portal login can be chosen as event admins.",
                };
            }
        }

        const { error: insertError } = await db.from("event_admins").insert(
            toAdd.map((profileId) => ({
                event_id: eventId,
                profile_id: profileId,
                granted_by: actorId,
            })),
        );
        if (insertError) return { error: insertError.message };
    }

    const desiredSet = new Set(uniqueDesired);
    const toRevokeIds = (currentRows ?? [])
        .filter((r) => !desiredSet.has(r.profile_id as string))
        .map((r) => r.id as string);

    if (toRevokeIds.length > 0) {
        const { error: revokeError } = await db
            .from("event_admins")
            .update({ revoked_at: new Date().toISOString(), revoked_by: actorId })
            .in("id", toRevokeIds);
        if (revokeError) return { error: revokeError.message };
    }

    return {};
}

/** What the current viewer may do on the events screens — drives buttons only. */
export async function getEventsCapabilityAction(): Promise<{
    canCreate: boolean;
    editableEventIds: string[];
}> {
    const ctx = await getCurrentContext();
    if (!ctx) return { canCreate: false, editableEventIds: [] };

    const canCreate = await canManageEvents();
    if (ctx.isPresident) return { canCreate: false, editableEventIds: [] };
    if (canCreate || (ctx.leadership ?? []).some((l) => (l.privileges ?? []).some((p) => p.tag === "CENTRAL"))) {
        const { data: allEvents } = await db.from("events").select("id");
        return {
            canCreate,
            editableEventIds: (allEvents ?? []).map((e) => e.id as string),
        };
    }

    const [{ data: events }, { data: adminRows }] = await Promise.all([
        db.from("events").select("id, config"),
        db
            .from("event_admins")
            .select("event_id")
            .eq("profile_id", ctx.profile.id)
            .is("revoked_at", null),
    ]);

    const directAdminEventIds = new Set((adminRows ?? []).map((r) => r.event_id as string));
    const editableEventIds: string[] = [];

    for (const ev of events ?? []) {
        const id = ev.id as string;
        if (directAdminEventIds.has(id)) {
            editableEventIds.push(id);
            continue;
        }
        const access = await eventAccessFor(ev.config as Record<string, unknown> | null, id);
        if (access.editForm) editableEventIds.push(id);
    }

    return { canCreate, editableEventIds };
}

/** What the current viewer may do with one event — drives the admin/edit links. */
export async function getMyEventAccessAction(slug: string): Promise<EventAccess> {
    const { data: event } = await db.from("events").select("id, config").eq("slug", slug).maybeSingle();
    if (!event) return NO_EVENT_ACCESS;
    const { read, write, editForm, manage } = await eventAccessFor(event.config, event.id);
    return { read, write, editForm, manage };
}

/** Units to choose from when assigning one to an event. System Admin only. */
export async function listEventUnitsAction() {
    if (!(await canManageEvents())) return [];
    const { data } = await db.from("units").select("slug, name, type").order("name");
    return data ?? [];
}

/**
 * Active-tenure leaders who can be chosen as event admins (mirroring getLoAdminsData).
 * System Admin only.
 */
export async function listEventAdminCandidatesAction(): Promise<EventAdminCandidate[]> {
    if (!(await canManageEvents())) return [];
    const tenureId = await activeTenureId();
    if (!tenureId) return [];

    const { data: rows, error } = await db
        .from("leadership")
        .select("profile_id, is_lead, profile:profiles!leadership_profile_id_fkey(first_name, last_name, email), position:leadership_positions(title)")
        .eq("tenure_id", tenureId)
        .is("ended_at", null);
    if (error) return [];

    const byProfile = new Map<string, { name: string; email: string | null; offices: string[] }>();
    for (const row of (rows ?? []) as any[]) {
        const p = Array.isArray(row.profile) ? row.profile[0] : row.profile;
        const pos = Array.isArray(row.position) ? row.position[0] : row.position;
        const entry = byProfile.get(row.profile_id) ?? {
            name: [p?.first_name, p?.last_name].filter(Boolean).join(" ") || "Unnamed member",
            email: p?.email ?? null,
            offices: [] as string[],
        };
        if (pos?.title) entry.offices.push(row.is_lead ? pos.title : `Assistant ${pos.title}`);
        byProfile.set(row.profile_id, entry);
    }

    const ids = [...byProfile.keys()];
    if (!ids.length) return [];

    const { data: logins } = await db
        .from("profile_login")
        .select("profile_id")
        .eq("is_active", true)
        .in("profile_id", ids);

    const withLogin = new Set((logins ?? []).map((l) => l.profile_id as string));

    return ids
        .map((id) => {
            const e = byProfile.get(id)!;
            return {
                profileId: id,
                name: e.name,
                email: e.email,
                offices: e.offices.join(", "),
                hasLogin: withLogin.has(id),
            };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
}

/** Load an event and editor metadata for `/events/[slug]/edit`. */
export async function getEventForEditAction(slug: string) {
    try {
        const { data: event, error } = await db
            .from("events")
            .select("*")
            .eq("slug", slug)
            .maybeSingle();

        if (error || !event) {
            return { success: false as const, error: "Event not found." };
        }

        const access = await eventAccessFor(event.config, event.id);
        if (!access.editForm && !access.manage) {
            return { success: false as const, error: "You don't have permission to edit this event." };
        }

        const [units, adminCandidates, currentAdmins] = access.manage
            ? await Promise.all([
                listEventUnitsAction(),
                listEventAdminCandidatesAction(),
                db
                    .from("event_admins")
                    .select("profile_id")
                    .eq("event_id", event.id)
                    .is("revoked_at", null),
            ])
            : [[], [], { data: [] as { profile_id: string }[] }];

        return {
            success: true as const,
            event,
            access: {
                read: access.read,
                write: access.write,
                editForm: access.editForm,
                manage: access.manage,
            },
            units,
            adminCandidates,
            adminProfileIds: (currentAdmins.data ?? []).map((r) => r.profile_id as string),
        };
    } catch (e: any) {
        return { success: false as const, error: e?.message || "Failed to load event." };
    }
}

export async function getEvents() {
    try {
        const { data: events, error } = await db
            .from('events')
            .select('*')
            .order('date', { ascending: false });

        if (error) {
            console.error('Error fetching events:', error);
            return {
                success: false,
                error: 'Failed to fetch events',
                data: null
            };
        }

        return {
            success: true,
            data: events || [],
            error: null
        };
    } catch (error) {
        console.error('Unexpected error:', error);
        return {
            success: false,
            error: 'An unexpected error occurred',
            data: null
        };
    }
}

export async function getEventBySlug(slug: string) {
    try {
        const { data: event, error } = await db
            .from('events')
            .select('*')
            .eq('slug', slug)
            .single();

        if (error) {
            console.error('Error fetching event:', error);
            return {
                success: false,
                error: 'Event not found',
                data: null
            };
        }

        return {
            success: true,
            data: event,
            error: null,
            // Outside production only @rcffuta.test addresses may register (see src/lib/env.ts).
            testEmailDomain: requiredTestEmailDomain(),
        };
    } catch (error) {
        console.error('Unexpected error:', error);
        return {
            success: false,
            error: 'An unexpected error occurred',
            data: null
        };
    }
}

export async function createEvent(data: {
    title: string;
    slug: string;
    description?: string;
    date: string;
    is_active: boolean;
    is_recurring: boolean;
    is_exclusive: boolean;
    config?: Record<string, unknown>;
    adminProfileIds?: string[];
}) {
    try {
        const ctx = await getCurrentContext();
        if (!ctx || !(await canManageEvents())) {
            return { success: false, error: "Only the System Admin can create events." };
        }

        const cleanSlug = normalizeSlug(data.slug || "");
        if (!data.title?.trim() || !cleanSlug) {
            return { success: false, error: "Title and URL identifier are required." };
        }
        if (RESERVED_SLUGS.has(cleanSlug)) {
            return { success: false, error: `"${cleanSlug}" is a reserved URL identifier. Choose another.` };
        }

        let cleanConfig: Record<string, unknown> = {};
        if (data.config !== undefined) {
            const checked = await checkedConfig(data.config, !!data.is_exclusive);
            if ("error" in checked) return { success: false, error: checked.error };
            cleanConfig = checked.config;
        }

        const { data: inserted, error } = await db
            .from('events')
            .insert({
                title: data.title.trim(),
                slug: cleanSlug,
                description: data.description,
                date: data.date,
                is_active: data.is_active,
                is_recurring: data.is_recurring,
                is_exclusive: data.is_exclusive,
                config: cleanConfig,
            })
            .select('id, slug')
            .single();

        if (error || !inserted) {
            console.error('Error creating event:', error);
            return { success: false, error: error?.message || "Failed to create event" };
        }

        if (data.adminProfileIds?.length) {
            const syncRes = await syncEventAdmins(inserted.id as string, data.adminProfileIds, ctx.profile.id);
            if (syncRes.error) {
                return { success: false, error: syncRes.error };
            }
        }

        revalidatePath('/events');
        revalidatePath('/dashboard');

        return { success: true, slug: inserted.slug as string };
    } catch (error: any) {
        console.error('Error creating event:', error);
        return { success: false, error: error.message || "Failed to create event" };
    }
}

export async function updateEvent(
    id: string,
    data: {
        title?: string;
        slug?: string;
        description?: string;
        date?: string;
        is_active?: boolean;
        is_recurring?: boolean;
        is_exclusive?: boolean;
        config?: Record<string, unknown>;
        adminProfileIds?: string[];
    },
) {
    try {
        if (!id) return { success: false, error: "Event ID is required" };

        const { data: existing, error: fetchError } = await db
            .from("events")
            .select("id, slug, is_exclusive, config")
            .eq("id", id)
            .maybeSingle();

        if (fetchError || !existing) {
            return { success: false, error: "Event not found." };
        }

        const access = await eventAccessFor(existing.config, existing.id);
        if (!access.ctx || (!access.manage && !access.editForm)) {
            return { success: false, error: "You don't have permission to edit this event." };
        }

        const nextIsExclusive = data.is_exclusive !== undefined
            ? data.is_exclusive
            : !!existing.is_exclusive;

        let nextConfig = data.config;
        if (nextConfig !== undefined) {
            if (!access.manage) {
                // Organizers (unit/level/chosen admins) can tweak registration & details,
                // never reassign the event's unit or level organizer.
                const preserved = { ...(nextConfig ?? {}) };
                const prevUnit = getEventUnitSlug(existing.config);
                const prevLevel = getEventLevelScope(existing.config);
                delete preserved.unit;
                delete preserved.level;
                if (prevUnit) preserved.unit = prevUnit;
                if (prevLevel) preserved.level = prevLevel;
                nextConfig = preserved;
            }

            const checked = await checkedConfig(nextConfig, nextIsExclusive);
            if ("error" in checked) return { success: false, error: checked.error };
            nextConfig = checked.config;
        }

        let nextSlug: string | undefined;
        if (access.manage && data.slug !== undefined) {
            const cleanSlug = normalizeSlug(data.slug);
            if (!cleanSlug) return { success: false, error: "URL identifier is required." };
            if (RESERVED_SLUGS.has(cleanSlug)) {
                return { success: false, error: `"${cleanSlug}" is a reserved URL identifier. Choose another.` };
            }
            nextSlug = cleanSlug;
        }

        const { error } = await db
            .from('events')
            .update({
                ...(data.title?.trim() && { title: data.title.trim() }),
                ...(nextSlug && { slug: nextSlug }),
                ...(data.description !== undefined && { description: data.description }),
                ...(data.date && { date: data.date }),
                ...(data.is_active !== undefined && { is_active: data.is_active }),
                ...(data.is_recurring !== undefined && { is_recurring: data.is_recurring }),
                ...(data.is_exclusive !== undefined && { is_exclusive: data.is_exclusive }),
                ...(nextConfig !== undefined && { config: nextConfig }),
            })
            .eq('id', id);

        if (error) {
            console.error('Error updating event:', error);
            return { success: false, error: error.message };
        }

        if (access.manage && data.adminProfileIds !== undefined) {
            const syncRes = await syncEventAdmins(id, data.adminProfileIds, access.ctx.profile.id);
            if (syncRes.error) {
                return { success: false, error: syncRes.error };
            }
        }

        const effectiveSlug = nextSlug ?? (existing.slug as string);
        revalidatePath('/events');
        revalidatePath(`/events/${effectiveSlug}`);
        revalidatePath(`/events/${effectiveSlug}/register`);
        revalidatePath(`/events/${effectiveSlug}/admin`);
        revalidatePath('/dashboard');

        return { success: true, slug: effectiveSlug };
    } catch (error: any) {
        console.error('Error updating event:', error);
        return { success: false, error: error.message || "Failed to update event" };
    }
}

/**
 * Live count of registrations + picks per option for custom choice fields.
 * Public: returns counts only, never registrant details.
 */
export async function getEventQuotaStatus(eventId: string): Promise<{
    success: boolean;
    totalRegistered: number;
    optionCounts: Record<string, Record<string, number>>;
}> {
    try {
        const { data: rows, error } = await db
            .from("event_registrations")
            .select("custom_answers")
            .eq("event_id", eventId);

        if (error) {
            return { success: false, totalRegistered: 0, optionCounts: {} };
        }

        const optionCounts: Record<string, Record<string, number>> = {};
        for (const r of rows ?? []) {
            const answers = r.custom_answers as Record<string, unknown> | null;
            if (!answers || typeof answers !== "object") continue;

            for (const [fieldId, val] of Object.entries(answers)) {
                if (!optionCounts[fieldId]) optionCounts[fieldId] = {};
                if (typeof val === "string" && val) {
                    optionCounts[fieldId][val] = (optionCounts[fieldId][val] ?? 0) + 1;
                } else if (Array.isArray(val)) {
                    for (const item of val) {
                        if (typeof item === "string" && item) {
                            optionCounts[fieldId][item] = (optionCounts[fieldId][item] ?? 0) + 1;
                        }
                    }
                }
            }
        }

        return {
            success: true,
            totalRegistered: rows?.length ?? 0,
            optionCounts,
        };
    } catch {
        return { success: false, totalRegistered: 0, optionCounts: {} };
    }
}

function validateAndCleanCustomAnswers(
    fields: CustomField[],
    rawAnswers: Record<string, unknown> | undefined,
):
    | {
        answers: Record<string, string | number | string[]>;
        optionLimits: Array<{ fieldId: string; option: string; quota: number }>;
    }
    | { error: string } {
    const input = rawAnswers && typeof rawAnswers === "object" ? rawAnswers : {};
    const answers: Record<string, string | number | string[]> = {};
    const optionLimits: Array<{ fieldId: string; option: string; quota: number }> = [];

    for (const field of fields) {
        const raw = input[field.id];

        if (field.type === "checkboxes") {
            const allowed = new Map((field.options ?? []).map((o) => [o.label, o]));
            const picked = Array.isArray(raw)
                ? Array.from(
                    new Set(
                        raw
                            .filter((v): v is string => typeof v === "string")
                            .map((v) => v.trim())
                            .filter((v) => allowed.has(v)),
                    ),
                )
                : [];

            if (field.required && picked.length === 0) {
                return { error: `Select at least one option for "${field.label}".` };
            }
            if (picked.length > 0) {
                answers[field.id] = picked;
                for (const optLabel of picked) {
                    const quota = allowed.get(optLabel)?.quota;
                    if (quota && quota > 0) {
                        optionLimits.push({ fieldId: field.id, option: optLabel, quota });
                    }
                }
            }
            continue;
        }

        if (isOptionFieldType(field.type)) {
            const allowed = new Map((field.options ?? []).map((o) => [o.label, o]));
            const value = typeof raw === "string" ? raw.trim() : "";

            if (field.required && !value) {
                return { error: `Select an option for "${field.label}".` };
            }
            if (value) {
                const match = allowed.get(value);
                if (!match) {
                    return { error: `Invalid selection for "${field.label}".` };
                }
                answers[field.id] = value;
                if (match.quota && match.quota > 0) {
                    optionLimits.push({ fieldId: field.id, option: value, quota: match.quota });
                }
            }
            continue;
        }

        if (field.type === "number") {
            const str = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
            if (field.required && !str) {
                return { error: `Enter a value for "${field.label}".` };
            }
            if (str) {
                const num = Number(str);
                if (!Number.isFinite(num)) {
                    return { error: `Enter a valid number for "${field.label}".` };
                }
                answers[field.id] = num;
            }
            continue;
        }

        // text / textarea
        const text = typeof raw === "string" ? raw.trim() : "";
        if (field.required && !text) {
            return { error: `Enter "${field.label}".` };
        }
        if (text) {
            answers[field.id] = text;
        }
    }

    return { answers, optionLimits };
}

/**
 * Register for an event. This endpoint is public, so everything that matters is
 * decided here rather than trusted from the form:
 *
 *   - the event must exist, be published, within its registration window, and under capacity;
 *   - a MEMBERS-ONLY (exclusive) event takes only recognised members — a signed-in
 *     portal user, or a level token plus the email on a member's record;
 *   - custom fields and per-option quotas are checked transactionally via
 *     `register_event_checked` so concurrent sign-ups cannot exceed quotas.
 */
export async function registerForEvent(data: {
    event_id: string;
    first_name?: string;
    last_name?: string;
    email?: string;
    phone_number?: string;
    gender?: string;
    level?: string;
    department?: string;
    matric_number?: string;
    /** Members-only events: the generation's level token (`RCF-XXXXX`). */
    level_token?: string;
    /** Answers to organizer-defined custom fields. */
    custom_answers?: Record<string, unknown>;
}) {
    try {
        const { data: event, error: eventError } = await db
            .from('events')
            .select('id, is_active, is_exclusive, config')
            .eq('id', data.event_id)
            .maybeSingle();

        if (eventError || !event) return { success: false, error: "This event could not be found." };

        const regConfig = getRegistrationConfig(event.config);
        if (!event.is_active || !regConfig.enabled) {
            return { success: false, error: "Registration for this event is closed." };
        }

        const windowState = getEventRegistrationWindowState(regConfig);
        if (windowState === "upcoming" && regConfig.opensAt) {
            return {
                success: false,
                error: `Registration opens on ${formatEventDateTime(parseEventDate(regConfig.opensAt))}.`,
            };
        }
        if (windowState === "closed") {
            return { success: false, error: "Registration for this event has closed." };
        }

        const customResult = validateAndCleanCustomAnswers(
            regConfig.customFields ?? [],
            data.custom_answers,
        );
        if ("error" in customResult) {
            return { success: false, error: customResult.error };
        }

        let row: Record<string, unknown>;

        if (event.is_exclusive) {
            const recognised = await recogniseEventMember(event.id, {
                levelToken: data.level_token,
                email: data.email,
            });
            if (!recognised.ok) return { success: false, error: recognised.error };

            const m = recognised.member;
            row = {
                first_name: m.firstName,
                last_name: m.lastName,
                email: m.email,
                // The record's phone if it has one; otherwise the one they gave us today.
                phone_number: m.phoneNumber || data.phone_number?.trim() || null,
                gender: parseGender(m.gender),
                level: m.level,
                department: m.department,
                matric_number: m.matricNumber,
                is_rcf_member: true,
                custom_answers: customResult.answers,
            };
        } else {
            const fields = regConfig.fields;
            const sessionProfileId = await getSessionProfileId();

            if (!data.first_name?.trim() || !data.last_name?.trim()) {
                return { success: false, error: "Enter your first and last name." };
            }

            const email = data.email?.trim() || "";
            if (fields.includes("email") && isBuiltInFieldRequired(regConfig, "email")) {
                if (!email) return { success: false, error: "Enter your email address." };
            }
            if (email) {
                const testError = testEmailError(email);
                if (testError) return { success: false, error: testError };
            }

            const phone = data.phone_number?.trim() || "";
            if (!sessionProfileId || (fields.includes("phone") && isBuiltInFieldRequired(regConfig, "phone"))) {
                if (!phone) {
                    return { success: false, error: "Enter your phone number." };
                }
                if (!PHONE_REGEX.test(phone)) {
                    return { success: false, error: "Enter a valid phone number." };
                }
            } else if (phone && !PHONE_REGEX.test(phone)) {
                return { success: false, error: "Enter a valid phone number." };
            }

            const checkRequired = (field: string, val: string | undefined, label: string) => {
                if (fields.includes(field) && isBuiltInFieldRequired(regConfig, field) && !val?.trim()) {
                    return label;
                }
                return null;
            };
            const missingMsg =
                checkRequired("gender", data.gender, "Select your gender.")
                || checkRequired("level", data.level, "Select your level.")
                || checkRequired("department", data.department, "Enter your department.")
                || checkRequired("matricNumber", data.matric_number, "Enter your matric number.");
            if (missingMsg) return { success: false, error: missingMsg };

            row = {
                first_name: data.first_name.trim(),
                last_name: data.last_name.trim(),
                email: email || null,
                phone_number: phone || null,
                // event_registrations.gender has NO check constraint, so whatever arrives is
                // what gets stored and every reader downstream has to cope. Normalise here.
                gender: parseGender(data.gender),
                level: data.level?.trim() || null,
                department: data.department?.trim() || null,
                matric_number: data.matric_number?.trim() || null,
                // A member only if a real session says so — not because the form claimed it.
                is_rcf_member: !!sessionProfileId,
                custom_answers: customResult.answers,
            };
        }

        const { data: rpcResult, error: rpcError } = await db.rpc("register_event_checked", {
            p_event_id: event.id,
            p_row: row,
            p_option_limits: customResult.optionLimits,
            p_capacity: regConfig.capacity ?? null,
        });

        if (rpcError || !rpcResult) {
            console.error('Error registering for event via RPC:', rpcError);
            return { success: false, error: "Registration failed. Please try again." };
        }

        const outcome = rpcResult as {
            ok: boolean;
            code?: string;
            error?: string;
            id?: string;
            first_name?: string;
            last_name?: string;
        };

        if (!outcome.ok) {
            return {
                success: false,
                error: outcome.error || "Registration failed. Please try again.",
                alreadyRegistered: outcome.code === "DUPLICATE_EMAIL" || outcome.code === "DUPLICATE_PHONE",
                quotaExceeded: outcome.code === "QUOTA_EXCEEDED" || outcome.code === "EVENT_FULL",
            };
        }

        return {
            success: true,
            data: {
                id: outcome.id,
                first_name: outcome.first_name,
                last_name: outcome.last_name,
            },
        };
    } catch (error: any) {
        console.error('Error in registerForEvent:', error);
        return { success: false, error: "Registration failed. Please try again." };
    }
}

export async function getEventRegistrationStats(eventId: string) {
    try {
        const { count, error: countError } = await db
            .from('event_registrations')
            .select('*', { count: 'exact', head: true })
            .eq('event_id', eventId);

        const { data: recent, error: recentError } = await db
            .from('event_registrations')
            .select('first_name, last_name, gender')
            .eq('event_id', eventId)
            .order('created_at', { ascending: false })
            .limit(5);

        if (countError || recentError) {
            console.error('Error fetching registration stats:', countError || recentError);
            return { success: false, error: 'Failed to fetch stats' };
        }

        return {
            success: true,
            data: {
                total: count || 0,
                recent: recent || []
            }
        };
    } catch (error) {
        console.error('Unexpected error in getEventRegistrationStats:', error);
        return { success: false, error: 'An error occurred' };
    }
}
