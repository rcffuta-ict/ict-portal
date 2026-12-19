"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
    AlertTriangle,
    ArrowDown,
    ArrowLeft,
    ArrowUp,
    Check,
    ClipboardList,
    Loader2,
    Lock,
    MapPin,
    Plus,
    Save,
    Search,
    ShieldCheck,
    Trash2,
    UserPlus,
    Users,
    X,
} from "lucide-react";
import { useForm } from "react-hook-form";
import {
    createEvent,
    updateEvent,
    type EventAdminCandidate,
} from "@/app/events/actions";
import {
    EVENT_TIME_ZONE_LABEL,
    EventConfig,
    EventRecord,
    fromDateTimeLocalValue,
    getEventLevelScope,
    getEventLocation,
    getEventUnitSlug,
    getRegistrationConfig,
    isOptionFieldType,
    toDateTimeLocalValue,
    type CustomField,
    type CustomFieldType,
} from "@/lib/event-utils";
import { LEVEL_SCOPE_TOKENS } from "@/lib/modules";
import { LEVEL_SCOPE_LABELS } from "@/lib/privileges";

interface EventEditorFormProps {
    mode: "create" | "edit";
    event?: EventRecord | null;
    canManage: boolean;
    units?: { slug: string; name: string; type: string }[];
    adminCandidates?: EventAdminCandidate[];
    initialAdminIds?: string[];
}

interface EventFormData {
    title: string;
    slug: string;
    description: string;
    date: string;
    venue: string;
    address: string;
    mapUrl: string;
    organizer: string;
    is_active: boolean;
    is_recurring: boolean;
    is_exclusive: boolean;
    requires_registration: boolean;
    reg_fields: string[];
    reg_optional_fields: string[];
    reg_capacity: string;
    reg_opens_at: string;
    reg_closes_at: string;
    reg_confirmation_message: string;
    reg_allow_guest: boolean;
    reg_allow_alumni: boolean;
    reg_allow_students: boolean;
}

const PROFILE_FIELDS = [
    { id: "firstName", label: "First name", alwaysRequired: true },
    { id: "lastName", label: "Last name", alwaysRequired: true },
    { id: "email", label: "Email address", alwaysRequired: false },
    { id: "phone", label: "Phone number", alwaysRequired: false },
    { id: "gender", label: "Gender", alwaysRequired: false },
    { id: "level", label: "Level / status", alwaysRequired: false },
    { id: "department", label: "Department", alwaysRequired: false },
    { id: "matricNumber", label: "Matric number", alwaysRequired: false },
] as const;

const CUSTOM_FIELD_TYPES: { value: CustomFieldType; label: string }[] = [
    { value: "text", label: "Short text" },
    { value: "textarea", label: "Long text" },
    { value: "number", label: "Number" },
    { value: "radio", label: "Radio (single choice)" },
    { value: "select", label: "Dropdown" },
    { value: "checkboxes", label: "Multiple choice" },
];

const fieldClass =
    "w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-900 outline-none transition-all placeholder:text-slate-400 focus:border-rcf-navy focus:ring-4 focus:ring-rcf-navy/10";

const smallFieldBase =
    "rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 outline-none transition-all placeholder:text-slate-400 focus:border-rcf-navy focus:ring-4 focus:ring-rcf-navy/10";

const smallFieldClass = `w-full ${smallFieldBase}`;

const labelClass = "block text-xs font-semibold uppercase tracking-wide text-slate-500";

function makeFieldId(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return `cf_${crypto.randomUUID().slice(0, 8)}`;
    }
    return `cf_${Math.random().toString(36).slice(2, 10)}`;
}

function Toggle({
    label,
    hint,
    ...rest
}: React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
    return (
        <label className="relative flex cursor-pointer items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 transition-colors hover:border-rcf-navy/30">
            <input type="checkbox" className="peer sr-only top-1/2 left-4" {...rest} />
            <span className="relative h-6 w-11 shrink-0 rounded-full bg-slate-200 transition-colors after:absolute after:top-1 after:left-1 after:h-4 after:w-4 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-rcf-navy peer-checked:after:translate-x-5 peer-focus-visible:ring-4 peer-focus-visible:ring-rcf-navy/20" />
            <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-900">{label}</span>
                {hint && <span className="block text-xs text-slate-500">{hint}</span>}
            </span>
        </label>
    );
}

export function EventEditorForm({
    mode,
    event,
    canManage,
    units = [],
    adminCandidates = [],
    initialAdminIds = [],
}: EventEditorFormProps) {
    const router = useRouter();
    const isEditing = mode === "edit" && !!event;

    const initialReg = useMemo(() => getRegistrationConfig(event?.config), [event?.config]);
    const initialLoc = useMemo(() => getEventLocation(event?.config), [event?.config]);

    const defaultValues = useMemo<EventFormData>(() => {
        if (!isEditing || !event) {
            return {
                title: "",
                slug: "",
                description: "",
                date: toDateTimeLocalValue(new Date()),
                venue: "",
                address: "",
                mapUrl: "",
                organizer: "",
                is_active: true,
                is_recurring: false,
                is_exclusive: false,
                requires_registration: false,
                reg_fields: ["firstName", "lastName", "email", "phone"],
                reg_optional_fields: [],
                reg_capacity: "",
                reg_opens_at: "",
                reg_closes_at: "",
                reg_confirmation_message: "",
                reg_allow_guest: true,
                reg_allow_alumni: true,
                reg_allow_students: true,
            };
        }

        const unitSlug = getEventUnitSlug(event.config);
        const levelScope = getEventLevelScope(event.config);
        const baseFields = initialReg.fields.length
            ? Array.from(
                new Set([
                    ...initialReg.fields,
                    ...(event.is_exclusive ? [] : ["phone"]),
                ]),
            )
            : ["firstName", "lastName", "email", "phone"];

        return {
            title: event.title,
            slug: event.slug,
            description: event.description || "",
            date: toDateTimeLocalValue(event.date),
            venue: initialLoc?.venue || "",
            address: initialLoc?.address || "",
            mapUrl: initialLoc?.mapUrl || "",
            organizer: unitSlug ? `unit:${unitSlug}` : levelScope ? `level:${levelScope}` : "",
            is_active: event.is_active,
            is_recurring: !!event.is_recurring,
            is_exclusive: !!event.is_exclusive,
            requires_registration: initialReg.enabled,
            reg_fields: baseFields,
            reg_optional_fields: initialReg.optionalFields ?? [],
            reg_capacity: initialReg.capacity ? String(initialReg.capacity) : "",
            reg_opens_at: initialReg.opensAt ? toDateTimeLocalValue(initialReg.opensAt) : "",
            reg_closes_at: initialReg.closesAt ? toDateTimeLocalValue(initialReg.closesAt) : "",
            reg_confirmation_message: initialReg.confirmationMessage ?? "",
            reg_allow_guest: initialReg.allowGuest ?? true,
            reg_allow_alumni: initialReg.allowAlumni ?? true,
            reg_allow_students: initialReg.allowStudents ?? true,
        };
    }, [isEditing, event, initialReg, initialLoc]);

    const {
        register,
        handleSubmit,
        watch,
        setValue,
        formState: { errors },
    } = useForm<EventFormData>({ defaultValues });

    const [customFields, setCustomFields] = useState<CustomField[]>(
        () => initialReg.customFields ?? [],
    );
    const [selectedAdminIds, setSelectedAdminIds] = useState<string[]>(initialAdminIds);
    const [adminQuery, setAdminQuery] = useState("");
    const [slugEdited, setSlugEdited] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const organizer = watch("organizer");
    const isRecurring = watch("is_recurring");
    const isExclusive = watch("is_exclusive");
    const requiresRegistration = watch("requires_registration");
    const selectedFields = watch("reg_fields") || [];
    const optionalFields = watch("reg_optional_fields") || [];

    const isFieldLocked = (fieldId: string) => !isExclusive && fieldId === "phone";

    const handleFieldToggle = (fieldId: string) => {
        if (isFieldLocked(fieldId)) return;
        const next = selectedFields.includes(fieldId)
            ? selectedFields.filter((f) => f !== fieldId)
            : [...selectedFields, fieldId];
        setValue("reg_fields", next, { shouldDirty: true });
    };

    const handleOptionalToggle = (fieldId: string) => {
        const next = optionalFields.includes(fieldId)
            ? optionalFields.filter((f) => f !== fieldId)
            : [...optionalFields, fieldId];
        setValue("reg_optional_fields", next, { shouldDirty: true });
    };

    const addCustomField = (type: CustomFieldType) => {
        const isChoice = isOptionFieldType(type);
        setCustomFields((prev) => [
            ...prev,
            {
                id: makeFieldId(),
                label: "",
                type,
                required: false,
                options: isChoice
                    ? [
                        { label: "Option 1", quota: null },
                        { label: "Option 2", quota: null },
                    ]
                    : undefined,
            },
        ]);
    };

    const updateCustomField = (index: number, patch: Partial<CustomField>) => {
        setCustomFields((prev) =>
            prev.map((f, i) => {
                if (i !== index) return f;
                const next = { ...f, ...patch };
                if (patch.type && isOptionFieldType(patch.type) && !next.options?.length) {
                    next.options = [
                        { label: "Option 1", quota: null },
                        { label: "Option 2", quota: null },
                    ];
                }
                if (patch.type && !isOptionFieldType(patch.type)) {
                    delete next.options;
                }
                return next;
            }),
        );
    };

    const moveCustomField = (index: number, direction: -1 | 1) => {
        const target = index + direction;
        if (target < 0 || target >= customFields.length) return;
        setCustomFields((prev) => {
            const copy = [...prev];
            const [item] = copy.splice(index, 1);
            copy.splice(target, 0, item);
            return copy;
        });
    };

    const removeCustomField = (index: number) => {
        setCustomFields((prev) => prev.filter((_, i) => i !== index));
    };

    const addOption = (fieldIndex: number) => {
        setCustomFields((prev) =>
            prev.map((f, i) => {
                if (i !== fieldIndex) return f;
                const opts = f.options ?? [];
                return {
                    ...f,
                    options: [...opts, { label: `Option ${opts.length + 1}`, quota: null }],
                };
            }),
        );
    };

    const updateOption = (
        fieldIndex: number,
        optIndex: number,
        patch: { label?: string; quota?: number | null },
    ) => {
        setCustomFields((prev) =>
            prev.map((f, i) => {
                if (i !== fieldIndex) return f;
                const opts = (f.options ?? []).map((o, j) => (j === optIndex ? { ...o, ...patch } : o));
                return { ...f, options: opts };
            }),
        );
    };

    const removeOption = (fieldIndex: number, optIndex: number) => {
        setCustomFields((prev) =>
            prev.map((f, i) => {
                if (i !== fieldIndex) return f;
                const opts = (f.options ?? []).filter((_, j) => j !== optIndex);
                return { ...f, options: opts };
            }),
        );
    };

    const selectedAdminSet = useMemo(() => new Set(selectedAdminIds), [selectedAdminIds]);
    const selectedAdmins = useMemo(
        () =>
            selectedAdminIds.map(
                (id) =>
                    adminCandidates.find((c) => c.profileId === id) ?? {
                        profileId: id,
                        name: "Assigned admin",
                        email: null,
                        offices: "",
                        hasLogin: true,
                    },
            ),
        [selectedAdminIds, adminCandidates],
    );

    const matchingCandidates = useMemo(() => {
        const needle = adminQuery.trim().toLowerCase();
        const pool = adminCandidates.filter((c) => !selectedAdminSet.has(c.profileId));
        if (!needle) return pool.slice(0, 8);
        return pool
            .filter((c) =>
                `${c.name} ${c.email ?? ""} ${c.offices}`.toLowerCase().includes(needle),
            )
            .slice(0, 12);
    }, [adminCandidates, adminQuery, selectedAdminSet]);

    const onSubmit = async (data: EventFormData) => {
        setError(null);

        // Validate custom fields before hitting the server so inline feedback is immediate.
        for (let i = 0; i < customFields.length; i++) {
            const cf = customFields[i];
            if (!cf.label.trim()) {
                setError(`Custom field #${i + 1} needs a question label.`);
                return;
            }
            if (isOptionFieldType(cf.type)) {
                const labels = (cf.options ?? []).map((o) => o.label.trim()).filter(Boolean);
                if (labels.length === 0) {
                    setError(`"${cf.label.trim()}" needs at least one option.`);
                    return;
                }
                const unique = new Set(labels.map((l) => l.toLowerCase()));
                if (unique.size !== labels.length) {
                    setError(`"${cf.label.trim()}" has duplicate option labels.`);
                    return;
                }
            }
        }

        const capNum = data.reg_capacity.trim() ? Number(data.reg_capacity) : null;
        if (capNum !== null && (!Number.isFinite(capNum) || capNum < 1)) {
            setError("Max capacity must be a positive whole number.");
            return;
        }

        const opensAt = data.reg_opens_at ? fromDateTimeLocalValue(data.reg_opens_at) : null;
        const closesAt = data.reg_closes_at ? fromDateTimeLocalValue(data.reg_closes_at) : null;
        if (opensAt && closesAt && new Date(closesAt).getTime() <= new Date(opensAt).getTime()) {
            setError("Registration close time must be after the open time.");
            return;
        }

        setIsSubmitting(true);
        try {
            const existingConfig = (event?.config as EventConfig | null) || {};
            const regFields = !data.is_exclusive && !data.reg_fields.includes("phone")
                ? [...data.reg_fields, "phone"]
                : data.reg_fields;

            const config: EventConfig = {
                ...existingConfig,
                registration: {
                    enabled: data.requires_registration,
                    fields: regFields,
                    optionalFields: data.reg_optional_fields.filter(
                        (f) => f !== "firstName" && f !== "lastName" && (data.is_exclusive || f !== "phone"),
                    ),
                    customFields: customFields.map((cf) => ({
                        ...cf,
                        label: cf.label.trim(),
                        placeholder: cf.placeholder?.trim() || undefined,
                        helpText: cf.helpText?.trim() || undefined,
                        options: cf.options
                            ?.map((o) => ({
                                label: o.label.trim(),
                                quota: o.quota && o.quota > 0 ? Math.floor(o.quota) : null,
                            }))
                            .filter((o) => !!o.label),
                    })),
                    capacity: capNum !== null ? Math.floor(capNum) : null,
                    opensAt,
                    closesAt,
                    confirmationMessage: data.reg_confirmation_message.trim() || null,
                    allowGuest: data.reg_allow_guest,
                    allowAlumni: data.reg_allow_alumni,
                    allowStudents: data.reg_allow_students,
                },
            };

            if (canManage) {
                if (data.organizer.startsWith("unit:")) {
                    config.unit = data.organizer.slice(5);
                    config.level = null;
                } else if (data.organizer.startsWith("level:")) {
                    config.level = data.organizer.slice(6);
                    config.unit = null;
                } else {
                    config.unit = null;
                    config.level = null;
                }
            }

            if (data.venue.trim()) {
                config.location = {
                    venue: data.venue.trim(),
                    address: data.address.trim() || undefined,
                    mapUrl: data.mapUrl.trim() || undefined,
                };
            } else {
                delete config.location;
            }

            const payload = {
                title: data.title,
                slug: data.slug,
                description: data.description,
                is_active: data.is_active,
                is_recurring: data.is_recurring,
                is_exclusive: data.is_exclusive,
                date: fromDateTimeLocalValue(data.date),
                config,
                ...(canManage ? { adminProfileIds: selectedAdminIds } : {}),
            };

            const result =
                isEditing && event
                    ? await updateEvent(event.id, payload)
                    : await createEvent(payload);

            if (result.success) {
                const targetSlug = ("slug" in result && result.slug) || data.slug;
                router.push(isEditing ? `/events/${targetSlug}/admin` : `/events/${targetSlug}`);
                router.refresh();
            } else {
                setError(result.error || `Failed to ${isEditing ? "update" : "create"} event.`);
            }
        } catch {
            setError("An unexpected error occurred. Please try again.");
        } finally {
            setIsSubmitting(false);
        }
    };

    const backHref = isEditing && event ? `/events/${event.slug}` : "/events";

    return (
        <div className="min-h-screen bg-slate-50 pb-24 sm:pb-12">
            {/* Sticky page bar */}
            <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 pt-safe backdrop-blur-sm">
                <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
                    <div className="flex min-w-0 items-center gap-3">
                        <Link
                            href={backHref}
                            aria-label="Back"
                            className="rounded-xl p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                        >
                            <ArrowLeft className="h-5 w-5" />
                        </Link>
                        <div className="min-w-0">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                                {canManage ? "Admin console" : "Event organizer"}
                            </p>
                            <h1 className="truncate text-lg font-bold text-slate-900 sm:text-xl">
                                {isEditing ? `Edit · ${event.title}` : "Create event"}
                            </h1>
                        </div>
                    </div>

                    <div className="hidden items-center gap-2 sm:flex">
                        <Link
                            href={backHref}
                            className="rounded-2xl px-4 py-2.5 text-sm font-semibold text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                        >
                            Cancel
                        </Link>
                        <button
                            type="button"
                            onClick={handleSubmit(onSubmit)}
                            disabled={isSubmitting}
                            className="inline-flex items-center gap-2 rounded-2xl bg-rcf-navy px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-rcf-navy-light disabled:opacity-60"
                        >
                            {isSubmitting ? (
                                <>
                                    <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                                    Saving…
                                </>
                            ) : (
                                <>
                                    <Save className="h-4 w-4" />
                                    {isEditing ? "Save changes" : "Create event"}
                                </>
                            )}
                        </button>
                    </div>
                </div>
            </header>

            <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
                <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
                    {error && (
                        <div
                            role="alert"
                            className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4"
                        >
                            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                            <p className="text-sm font-medium text-red-700">{error}</p>
                        </div>
                    )}

                    {/* 1. Basics */}
                    <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 sm:p-7">
                        <h2 className="text-base font-bold text-slate-900">Event details</h2>

                        <div className="space-y-1.5">
                            <label className={labelClass} htmlFor="event-title">
                                Event title
                            </label>
                            <input
                                id="event-title"
                                {...register("title", { required: "Title is required" })}
                                placeholder="e.g. Singles Weekend 2026"
                                className={fieldClass}
                                onChange={(e) => {
                                    const val = e.target.value;
                                    setValue("title", val, { shouldDirty: true });
                                    if (!isEditing && !slugEdited) {
                                        setValue(
                                            "slug",
                                            val
                                                .toLowerCase()
                                                .replace(/[^a-z0-9]+/g, "-")
                                                .replace(/(^-|-$)/g, ""),
                                            { shouldDirty: true },
                                        );
                                    }
                                }}
                            />
                            {errors.title && (
                                <p className="text-xs font-medium text-red-600">{errors.title.message}</p>
                            )}
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                <label className={labelClass} htmlFor="event-slug">
                                    URL identifier
                                </label>
                                <div className="relative">
                                    <input
                                        id="event-slug"
                                        {...register("slug", { required: "Slug is required" })}
                                        placeholder="freshers-welcome-27"
                                        readOnly={isEditing || !canManage}
                                        onChange={(e) => {
                                            setSlugEdited(true);
                                            setValue("slug", e.target.value, { shouldDirty: true });
                                        }}
                                        className={`${fieldClass} font-mono text-xs ${
                                            isEditing || !canManage
                                                ? "cursor-not-allowed bg-slate-50 pr-10 text-slate-400"
                                                : ""
                                        }`}
                                    />
                                    {(isEditing || !canManage) && (
                                        <Lock className="absolute top-1/2 right-4 h-4 w-4 -translate-y-1/2 text-slate-300" />
                                    )}
                                </div>
                                {errors.slug && (
                                    <p className="text-xs font-medium text-red-600">{errors.slug.message}</p>
                                )}
                            </div>

                            <div className="space-y-1.5">
                                <label className={labelClass} htmlFor="event-date">
                                    {isRecurring ? "First occurrence" : "Date & time"}
                                    <span className="ml-1 normal-case text-slate-400">
                                        ({EVENT_TIME_ZONE_LABEL})
                                    </span>
                                </label>
                                <input
                                    id="event-date"
                                    type="datetime-local"
                                    {...register("date", { required: "Date is required" })}
                                    className={fieldClass}
                                />
                                {errors.date && (
                                    <p className="text-xs font-medium text-red-600">{errors.date.message}</p>
                                )}
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <label className={labelClass} htmlFor="event-description">
                                Description
                            </label>
                            <textarea
                                id="event-description"
                                {...register("description")}
                                rows={4}
                                placeholder="What should attendees expect?"
                                className={`${fieldClass} resize-y leading-relaxed`}
                            />
                        </div>
                    </section>

                    {/* 2. Location */}
                    <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 sm:p-7">
                        <div className="flex items-center gap-2">
                            <MapPin className="h-4 w-4 text-rcf-navy" />
                            <h2 className="text-base font-bold text-slate-900">Location</h2>
                        </div>
                        <p className="-mt-2 text-xs text-slate-500">
                            Shown on the event page and the registration screen. Leave venue empty if
                            still to be announced.
                        </p>

                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-1.5 sm:col-span-2">
                                <label className={labelClass} htmlFor="event-venue">
                                    Venue
                                </label>
                                <input
                                    id="event-venue"
                                    {...register("venue")}
                                    placeholder="e.g. RCF Auditorium, South Gate"
                                    className={fieldClass}
                                />
                            </div>

                            <div className="space-y-1.5">
                                <label className={labelClass} htmlFor="event-address">
                                    Address / landmark
                                </label>
                                <input
                                    id="event-address"
                                    {...register("address")}
                                    placeholder="FUTA South Campus, Akure"
                                    className={fieldClass}
                                />
                            </div>

                            <div className="space-y-1.5">
                                <label className={labelClass} htmlFor="event-map">
                                    Map link (optional)
                                </label>
                                <input
                                    id="event-map"
                                    type="url"
                                    {...register("mapUrl")}
                                    placeholder="https://maps.google.com/..."
                                    className={fieldClass}
                                />
                            </div>
                        </div>
                    </section>

                    {/* 3. Visibility */}
                    <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 sm:p-7">
                        <h2 className="text-base font-bold text-slate-900">Visibility & access</h2>
                        <div className="grid gap-3 sm:grid-cols-3">
                            <Toggle
                                label="Published"
                                hint="Visible on /events"
                                {...register("is_active")}
                            />
                            <Toggle
                                label="Recurring"
                                hint="Repeats periodically"
                                {...register("is_recurring")}
                            />
                            <Toggle
                                label="Members only"
                                hint="Level token + email"
                                {...register("is_exclusive")}
                            />
                        </div>
                        {isExclusive && (
                            <p className="rounded-2xl bg-rcf-navy/5 px-4 py-3 text-xs leading-relaxed text-slate-600">
                                Only fellowship members can register. They confirm with their level
                                token and member email, so profile details come from the roster — and
                                any custom questions you add below will still be collected.
                            </p>
                        )}
                    </section>

                    {/* 4. Organizers & Chosen Event Admins (System Admin only) */}
                    {canManage && (
                        <section className="space-y-6 rounded-3xl border border-slate-200 bg-white p-5 sm:p-7">
                            <div className="flex items-center gap-2">
                                <ShieldCheck className="h-4 w-4 text-rcf-navy" />
                                <h2 className="text-base font-bold text-slate-900">
                                    Organizers & event admins
                                </h2>
                            </div>

                            <div className="space-y-2">
                                <label className={labelClass} htmlFor="event-organizer">
                                    Run by (unit or level)
                                </label>
                                <select
                                    id="event-organizer"
                                    value={organizer}
                                    onChange={(e) =>
                                        setValue("organizer", e.target.value, { shouldDirty: true })
                                    }
                                    className={fieldClass}
                                >
                                    <option value="">No unit or level</option>
                                    {units.length > 0 && (
                                        <optgroup label="Units & teams">
                                            {units.map((u) => (
                                                <option key={u.slug} value={`unit:${u.slug}`}>
                                                    {u.name}
                                                </option>
                                            ))}
                                        </optgroup>
                                    )}
                                    <optgroup label="Levels">
                                        {LEVEL_SCOPE_TOKENS.map((token) => (
                                            <option key={token} value={`level:${token}`}>
                                                {LEVEL_SCOPE_LABELS[token] ?? token}
                                            </option>
                                        ))}
                                    </optgroup>
                                </select>
                                <p className="text-xs leading-relaxed text-slate-500">
                                    Optional. That unit&rsquo;s Excos or that level&rsquo;s
                                    Coordinators (plus 500 Level Coordinators) get this event&rsquo;s
                                    console and form editor.
                                </p>
                            </div>

                            <div className="space-y-3 border-t border-slate-100 pt-5">
                                <div className="flex items-center gap-2">
                                    <Users className="h-4 w-4 text-slate-400" />
                                    <div>
                                        <h3 className="text-sm font-bold text-slate-900">
                                            Chosen event admins
                                        </h3>
                                        <p className="text-xs text-slate-500">
                                            Assign specific Excos to handle this event — useful when
                                            an event is run by chosen people instead of one unit or
                                            level. Only Excos with a portal login can be selected.
                                        </p>
                                    </div>
                                </div>

                                {selectedAdmins.length > 0 && (
                                    <div className="flex flex-wrap gap-2">
                                        {selectedAdmins.map((admin) => (
                                            <span
                                                key={admin.profileId}
                                                className="inline-flex items-center gap-2 rounded-full border border-rcf-navy/20 bg-rcf-navy/5 py-1.5 pr-2 pl-3 text-xs font-semibold text-rcf-navy"
                                            >
                                                <span>{admin.name}</span>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setSelectedAdminIds((prev) =>
                                                            prev.filter((id) => id !== admin.profileId),
                                                        )
                                                    }
                                                    aria-label={`Remove ${admin.name}`}
                                                    className="rounded-full p-0.5 text-rcf-navy/60 transition-colors hover:bg-rcf-navy/10 hover:text-rcf-navy"
                                                >
                                                    <X className="h-3.5 w-3.5" />
                                                </button>
                                            </span>
                                        ))}
                                    </div>
                                )}

                                <div className="relative">
                                    <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                                    <label htmlFor="event-admin-search" className="sr-only">
                                        Search Excos to add as event admin
                                    </label>
                                    <input
                                        id="event-admin-search"
                                        type="search"
                                        value={adminQuery}
                                        onChange={(e) => setAdminQuery(e.target.value)}
                                        placeholder="Search active Excos by name, email, or office…"
                                        className="w-full rounded-2xl border border-slate-200 bg-slate-50 py-2.5 pr-4 pl-10 text-sm text-slate-900 outline-none transition-all placeholder:text-slate-400 focus:border-rcf-navy focus:bg-white focus:ring-4 focus:ring-rcf-navy/10"
                                    />
                                </div>

                                <div className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-2xl border border-slate-200">
                                    {matchingCandidates.length === 0 ? (
                                        <p className="px-4 py-4 text-center text-xs text-slate-400">
                                            {adminCandidates.length === 0
                                                ? "No active-tenure leaders found."
                                                : "No matching Excos left to add."}
                                        </p>
                                    ) : (
                                        matchingCandidates.map((candidate) => (
                                            <div
                                                key={candidate.profileId}
                                                className="flex items-center justify-between gap-3 px-4 py-2.5"
                                            >
                                                <div className="min-w-0">
                                                    <p className="truncate text-sm font-semibold text-slate-900">
                                                        {candidate.name}
                                                    </p>
                                                    <p className="truncate text-xs text-slate-500">
                                                        {candidate.offices || candidate.email || "Leader"}
                                                    </p>
                                                </div>
                                                {candidate.hasLogin ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedAdminIds((prev) => [
                                                                ...prev,
                                                                candidate.profileId,
                                                            ]);
                                                            setAdminQuery("");
                                                        }}
                                                        className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-rcf-navy transition-colors hover:border-rcf-navy hover:bg-rcf-navy hover:text-white"
                                                    >
                                                        <UserPlus className="h-3.5 w-3.5" />
                                                        Add
                                                    </button>
                                                ) : (
                                                    <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-400">
                                                        No portal login
                                                    </span>
                                                )}
                                            </div>
                                        ))
                                    )}
                                </div>
                            </div>
                        </section>
                    )}

                    {/* 5. Registration & Custom Form Builder */}
                    <section className="space-y-6 rounded-3xl border border-slate-200 bg-white p-5 sm:p-7">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <h2 className="text-base font-bold text-slate-900">Registration form</h2>
                                <p className="text-xs text-slate-500">
                                    Configure capacity, open/close times, standard fields, and custom
                                    questions with option quotas.
                                </p>
                            </div>
                            <Toggle
                                label="Collect registrations"
                                {...register("requires_registration")}
                            />
                        </div>

                        {requiresRegistration && (
                            <div className="space-y-6">
                                {/* Organizer registration tweaks */}
                                <div className="space-y-4 rounded-2xl bg-slate-50 p-4 sm:p-5">
                                    <h3 className="text-sm font-bold text-slate-900">
                                        Registration controls
                                    </h3>

                                    <div className="grid gap-4 sm:grid-cols-3">
                                        <div className="space-y-1.5">
                                            <label className={labelClass} htmlFor="reg-capacity">
                                                Max attendees (optional)
                                            </label>
                                            <input
                                                id="reg-capacity"
                                                type="number"
                                                min={1}
                                                step={1}
                                                placeholder="Unlimited"
                                                {...register("reg_capacity")}
                                                className={smallFieldClass}
                                            />
                                        </div>

                                        <div className="space-y-1.5">
                                            <label className={labelClass} htmlFor="reg-opens">
                                                Opens at ({EVENT_TIME_ZONE_LABEL})
                                            </label>
                                            <input
                                                id="reg-opens"
                                                type="datetime-local"
                                                {...register("reg_opens_at")}
                                                className={smallFieldClass}
                                            />
                                        </div>

                                        <div className="space-y-1.5">
                                            <label className={labelClass} htmlFor="reg-closes">
                                                Closes at ({EVENT_TIME_ZONE_LABEL})
                                            </label>
                                            <input
                                                id="reg-closes"
                                                type="datetime-local"
                                                {...register("reg_closes_at")}
                                                className={smallFieldClass}
                                            />
                                        </div>
                                    </div>

                                    <div className="space-y-1.5">
                                        <label className={labelClass} htmlFor="reg-confirmation">
                                            Confirmation note (shown with QR ticket)
                                        </label>
                                        <textarea
                                            id="reg-confirmation"
                                            rows={2}
                                            placeholder="e.g. Join the WhatsApp group after registering, or arrive 15 minutes early."
                                            {...register("reg_confirmation_message")}
                                            className={`${smallFieldClass} resize-y`}
                                        />
                                    </div>

                                    <div className="space-y-2.5 pt-1">
                                        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                            Who can register
                                        </div>
                                        <div className="grid gap-3 sm:grid-cols-3">
                                            <Toggle
                                                label="Students"
                                                hint="Current undergrads"
                                                {...register("reg_allow_students")}
                                            />
                                            <Toggle
                                                label="Alumni"
                                                hint="Graduated members"
                                                {...register("reg_allow_alumni")}
                                            />
                                            <Toggle
                                                label="Guests"
                                                hint="External visitors"
                                                {...register("reg_allow_guest")}
                                            />
                                        </div>
                                    </div>
                                </div>

                                {/* Standard profile fields */}
                                <div className="space-y-3 rounded-2xl bg-slate-50 p-4 sm:p-5">
                                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                                        <ClipboardList className="h-4 w-4 text-slate-400" />
                                        Standard attendee fields
                                    </div>
                                    <p className="text-xs text-slate-500">
                                        Pick which built-in fields to show on open registrations, and
                                        whether optional fields are required.
                                    </p>

                                    <div className="grid gap-2.5 sm:grid-cols-2">
                                        {PROFILE_FIELDS.map((field) => {
                                            const locked = isFieldLocked(field.id);
                                            const isSelected = locked || selectedFields.includes(field.id);
                                            const canMarkOptional =
                                                isSelected && !locked && !field.alwaysRequired;
                                            const isRequired =
                                                !canMarkOptional || !optionalFields.includes(field.id);

                                            return (
                                                <div
                                                    key={field.id}
                                                    className={`flex items-center justify-between gap-2 rounded-xl border bg-white px-3 py-2.5 transition-colors ${
                                                        isSelected
                                                            ? "border-rcf-navy text-rcf-navy"
                                                            : "border-slate-200 text-slate-500"
                                                    }`}
                                                >
                                                    <button
                                                        type="button"
                                                        aria-pressed={isSelected}
                                                        disabled={locked}
                                                        onClick={() => handleFieldToggle(field.id)}
                                                        className={`flex min-w-0 flex-1 items-center gap-2 text-left ${
                                                            locked ? "cursor-default" : ""
                                                        }`}
                                                    >
                                                        <span
                                                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                                                isSelected
                                                                    ? "border-rcf-navy bg-rcf-navy"
                                                                    : "border-slate-300"
                                                            }`}
                                                        >
                                                            {isSelected && (
                                                                <Check className="h-3 w-3 text-white" />
                                                            )}
                                                        </span>
                                                        <span className="truncate text-xs font-semibold">
                                                            {field.label}
                                                        </span>
                                                        {locked && (
                                                            <Lock
                                                                className="h-3 w-3 shrink-0 text-slate-400"
                                                                aria-label="Required"
                                                            />
                                                        )}
                                                    </button>

                                                    {canMarkOptional && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOptionalToggle(field.id)}
                                                            className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-bold uppercase tracking-wide transition-colors ${
                                                                isRequired
                                                                    ? "bg-rcf-navy/10 text-rcf-navy"
                                                                    : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                                                            }`}
                                                        >
                                                            {isRequired ? "Required" : "Optional"}
                                                        </button>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>

                                    {!isExclusive && (
                                        <p className="text-xs text-slate-500">
                                            Phone number is always required when collecting details
                                            from people not on the fellowship database.
                                        </p>
                                    )}
                                </div>

                                {/* Custom fields builder */}
                                <div className="space-y-4 rounded-2xl bg-slate-50 p-4 sm:p-5">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div>
                                            <h3 className="text-sm font-bold text-slate-900">
                                                Custom questions
                                            </h3>
                                            <p className="text-xs text-slate-500">
                                                Add custom questions (including radio or multiple-choice
                                                options with per-option seat quotas).
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => addCustomField("radio")}
                                            className="inline-flex items-center gap-1.5 rounded-xl bg-rcf-navy px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-rcf-navy-light"
                                        >
                                            <Plus className="h-3.5 w-3.5" />
                                            Add question
                                        </button>
                                    </div>

                                    {customFields.length === 0 ? (
                                        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center">
                                            <p className="text-sm font-medium text-slate-600">
                                                No custom questions yet
                                            </p>
                                            <p className="mt-1 text-xs text-slate-400">
                                                Add workshops, bus routes, T-shirt sizes, or any extra
                                                question attendees should answer.
                                            </p>
                                            <div className="mt-4 flex flex-wrap justify-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => addCustomField("text")}
                                                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-rcf-navy/40"
                                                >
                                                    + Short text
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => addCustomField("radio")}
                                                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-rcf-navy/40"
                                                >
                                                    + Single choice (Radio)
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => addCustomField("checkboxes")}
                                                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-rcf-navy/40"
                                                >
                                                    + Multiple choice
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="space-y-4">
                                            {customFields.map((cf, index) => {
                                                const hasOptions = isOptionFieldType(cf.type);
                                                return (
                                                    <div
                                                        key={cf.id}
                                                        className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4"
                                                    >
                                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                                            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                                                                Question {index + 1}
                                                            </span>
                                                            <div className="flex items-center gap-1.5">
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        updateCustomField(index, {
                                                                            required: !cf.required,
                                                                        })
                                                                    }
                                                                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                                                                        cf.required
                                                                            ? "bg-rcf-navy text-white"
                                                                            : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                                                                    }`}
                                                                >
                                                                    {cf.required ? "Required" : "Optional"}
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => moveCustomField(index, -1)}
                                                                    disabled={index === 0}
                                                                    aria-label="Move question up"
                                                                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                                                                >
                                                                    <ArrowUp className="h-4 w-4" />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => moveCustomField(index, 1)}
                                                                    disabled={index === customFields.length - 1}
                                                                    aria-label="Move question down"
                                                                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                                                                >
                                                                    <ArrowDown className="h-4 w-4" />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => removeCustomField(index)}
                                                                    aria-label="Delete question"
                                                                    className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                                                                >
                                                                    <Trash2 className="h-4 w-4" />
                                                                </button>
                                                            </div>
                                                        </div>

                                                        <div className="grid gap-3 sm:grid-cols-3">
                                                            <div className="space-y-1 sm:col-span-2">
                                                                <label className={labelClass}>
                                                                    Question / label
                                                                </label>
                                                                <input
                                                                    value={cf.label}
                                                                    onChange={(e) =>
                                                                        updateCustomField(index, {
                                                                            label: e.target.value,
                                                                        })
                                                                    }
                                                                    placeholder="e.g. Which workshop session are you joining?"
                                                                    className={smallFieldClass}
                                                                />
                                                            </div>
                                                            <div className="space-y-1">
                                                                <label className={labelClass}>
                                                                    Field type
                                                                </label>
                                                                <select
                                                                    value={cf.type}
                                                                    onChange={(e) =>
                                                                        updateCustomField(index, {
                                                                            type: e.target.value as CustomFieldType,
                                                                        })
                                                                    }
                                                                    className={smallFieldClass}
                                                                >
                                                                    {CUSTOM_FIELD_TYPES.map((t) => (
                                                                        <option key={t.value} value={t.value}>
                                                                            {t.label}
                                                                        </option>
                                                                    ))}
                                                                </select>
                                                            </div>
                                                        </div>

                                                        <div className="grid gap-3 sm:grid-cols-2">
                                                            {!hasOptions && (
                                                                <div className="space-y-1">
                                                                    <label className={labelClass}>
                                                                        Placeholder (optional)
                                                                    </label>
                                                                    <input
                                                                        value={cf.placeholder ?? ""}
                                                                        onChange={(e) =>
                                                                            updateCustomField(index, {
                                                                                placeholder: e.target.value,
                                                                            })
                                                                        }
                                                                        placeholder="Type your answer..."
                                                                        className={smallFieldClass}
                                                                    />
                                                                </div>
                                                            )}
                                                            <div
                                                                className={`space-y-1 ${
                                                                    hasOptions ? "sm:col-span-2" : ""
                                                                }`}
                                                            >
                                                                <label className={labelClass}>
                                                                    Helper note (optional)
                                                                </label>
                                                                <input
                                                                    value={cf.helpText ?? ""}
                                                                    onChange={(e) =>
                                                                        updateCustomField(index, {
                                                                            helpText: e.target.value,
                                                                        })
                                                                    }
                                                                    placeholder="Short hint shown under the question"
                                                                    className={smallFieldClass}
                                                                />
                                                            </div>
                                                        </div>

                                                        {hasOptions && (
                                                            <div className="space-y-2 rounded-xl bg-slate-50 p-3">
                                                                <div className="flex items-center justify-between gap-2">
                                                                    <span className="text-xs font-semibold text-slate-600">
                                                                        Options &amp; max quota (leave quota
                                                                        blank for unlimited)
                                                                    </span>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => addOption(index)}
                                                                        className="text-xs font-bold text-rcf-navy hover:underline"
                                                                    >
                                                                        + Add option
                                                                    </button>
                                                                </div>

                                                                <div className="space-y-2">
                                                                    {(cf.options ?? []).map((opt, optIdx) => (
                                                                        <div
                                                                            key={optIdx}
                                                                            className="flex items-center gap-2"
                                                                        >
                                                                            <input
                                                                                value={opt.label}
                                                                                onChange={(e) =>
                                                                                    updateOption(
                                                                                        index,
                                                                                        optIdx,
                                                                                        { label: e.target.value },
                                                                                    )
                                                                                }
                                                                                placeholder={`Option ${optIdx + 1}`}
                                                                                className={`${smallFieldBase} min-w-0 flex-1`}
                                                                            />
                                                                            <input
                                                                                type="number"
                                                                                min={1}
                                                                                step={1}
                                                                                value={opt.quota ?? ""}
                                                                                onChange={(e) => {
                                                                                    const val = e.target.value.trim();
                                                                                    updateOption(index, optIdx, {
                                                                                        quota: val
                                                                                            ? Math.max(1, Number(val))
                                                                                            : null,
                                                                                    });
                                                                                }}
                                                                                placeholder="Max"
                                                                                aria-label="Maximum picks allowed"
                                                                                className={`${smallFieldBase} w-20 shrink-0 sm:w-24`}
                                                                            />
                                                                            <button
                                                                                type="button"
                                                                                onClick={() =>
                                                                                    removeOption(index, optIdx)
                                                                                }
                                                                                disabled={(cf.options ?? []).length <= 1}
                                                                                aria-label="Remove option"
                                                                                className="shrink-0 rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                                                                            >
                                                                                <X className="h-4 w-4" />
                                                                            </button>
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </section>
                </form>
            </main>

            {/* Mobile sticky submit bar */}
            <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 px-4 py-3 pb-safe backdrop-blur-sm sm:hidden">
                <div className="flex items-center gap-3">
                    <Link
                        href={backHref}
                        className="rounded-2xl px-4 py-3 text-sm font-semibold text-slate-500 hover:bg-slate-100"
                    >
                        Cancel
                    </Link>
                    <button
                        type="button"
                        onClick={handleSubmit(onSubmit)}
                        disabled={isSubmitting}
                        className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-rcf-navy px-5 py-3 text-sm font-semibold text-white hover:bg-rcf-navy-light disabled:opacity-60"
                    >
                        {isSubmitting ? (
                            <>
                                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                                Saving…
                            </>
                        ) : (
                            <>
                                <Save className="h-4 w-4" />
                                {isEditing ? "Save changes" : "Create event"}
                            </>
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
}
