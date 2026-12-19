"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import QRCode from "react-qr-code";
import { Resolver, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion, useReducedMotion } from "framer-motion";
import {
    AlertCircle,
    ArrowLeft,
    CalendarDays,
    Check,
    CheckCircle2,
    Clock,
    Loader2,
    Lock,
    LogIn,
    MapPin,
    X,
} from "lucide-react";
import { useProfileStore } from "@/lib/stores/profile.store";
import { getEventBySlug, getEventQuotaStatus, registerForEvent } from "../../actions";
import { CompactPreloader } from "@/components/ui/preloader";
import { Logo } from "@/components/ui/logo";
import { GENDER_OPTIONS } from "@/lib/gender";
import { parseLevelTokenInput } from "@/lib/level-token";
import {
    EVENT_TIME_ZONE_LABEL,
    EventRecord,
    EventRegistrationConfig,
    formatEventDate,
    formatEventDateTime,
    formatEventTime,
    getEventLocation,
    getEventRegistrationWindowState,
    getRegistrationConfig,
    isBuiltInFieldRequired,
    isOptionFieldType,
    levelOptionsFor,
    parseEventDate,
    type CustomField,
} from "@/lib/event-utils";

/* -------------------------------------------------------------------------- */
/* Page shell — handles loading / not-found / closed states                    */
/* -------------------------------------------------------------------------- */

export default function GenericEventRegistration() {
    const params = useParams();
    const slug = params.slug as string;

    const [event, setEvent] = useState<EventRecord | null>(null);
    const [testEmailDomain, setTestEmailDomain] = useState<string | null>(null);
    const [totalRegistered, setTotalRegistered] = useState(0);
    const [optionCounts, setOptionCounts] = useState<Record<string, Record<string, number>>>({});
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const refreshQuotas = useCallback(async (eventId: string) => {
        const quotaRes = await getEventQuotaStatus(eventId).catch(() => null);
        if (quotaRes?.success) {
            setTotalRegistered(quotaRes.totalRegistered);
            setOptionCounts(quotaRes.optionCounts);
        }
    }, []);

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const result = await getEventBySlug(slug);
            if (result.success && result.data) {
                const ev = result.data as EventRecord;
                setEvent(ev);
                setTestEmailDomain(result.testEmailDomain ?? null);
                await refreshQuotas(ev.id);
            } else {
                setError(result.error || "Event not found");
            }
        } catch (err) {
            console.error("Failed to load event:", err);
            setError("We couldn't load this event. Please check your connection.");
        } finally {
            setLoading(false);
        }
    }, [slug, refreshQuotas]);

    useEffect(() => {
        load();
    }, [load]);

    if (loading) {
        return <CompactPreloader title="Loading registration..." showUserIcon={false} />;
    }

    if (error || !event) {
        return (
            <Centered
                title="Registration unavailable"
                description={error || "This event could not be found."}
                icon={<AlertCircle className="h-8 w-8 text-red-500" />}
            >
                <button
                    type="button"
                    onClick={load}
                    className="rounded-2xl bg-rcf-navy px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-rcf-navy-light"
                >
                    Try again
                </button>
                <Link
                    href="/events"
                    className="rounded-2xl px-6 py-3 text-sm font-semibold text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                >
                    Browse events
                </Link>
            </Centered>
        );
    }

    return (
        <RegistrationView
            event={event}
            slug={slug}
            testEmailDomain={testEmailDomain}
            totalRegistered={totalRegistered}
            optionCounts={optionCounts}
            onRefreshQuotas={() => refreshQuotas(event.id)}
        />
    );
}

/* -------------------------------------------------------------------------- */
/* Form                                                                        */
/* -------------------------------------------------------------------------- */

type FieldName =
    | "firstName"
    | "lastName"
    | "email"
    | "phone"
    | "gender"
    | "level"
    | "department"
    | "matricNumber";
type FormValues = Record<FieldName, string>;
type CustomAnswersState = Record<string, string | string[]>;

const EMPTY_VALUES: FormValues = {
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    gender: "",
    level: "",
    department: "",
    matricNumber: "",
};

/**
 * Only the fields the admin chose to collect are validated. Outside production the
 * email must also use the test domain (the server refuses anything else anyway).
 */
function buildSchema(
    fields: string[],
    regConfig: EventRegistrationConfig,
    isAuthenticated: boolean,
    testEmailDomain: string | null,
) {
    const required = (message: string) => z.string().trim().min(1, message);
    const optional = z.string().optional();

    const req = (id: FieldName) =>
        fields.includes(id) &&
        isBuiltInFieldRequired(regConfig, id, !isAuthenticated && id === "phone");

    const shape: Record<FieldName, z.ZodTypeAny> = {
        firstName: fields.includes("firstName")
            ? required("Enter your first name")
            : optional,
        lastName: fields.includes("lastName") ? required("Enter your last name") : optional,
        email: fields.includes("email")
            ? z
                .string()
                .trim()
                .superRefine((v, ctx) => {
                    if (req("email") && !v) {
                        ctx.addIssue({ code: "custom", message: "Enter your email address" });
                        return;
                    }
                    if (!v) return;
                    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) {
                        ctx.addIssue({ code: "custom", message: "Enter a valid email address" });
                        return;
                    }
                    if (testEmailDomain && !v.toLowerCase().endsWith(`@${testEmailDomain}`)) {
                        ctx.addIssue({
                            code: "custom",
                            message: `This is a test environment: use an @${testEmailDomain} email address.`,
                        });
                    }
                })
            : optional,
        phone: fields.includes("phone")
            ? z
                .string()
                .trim()
                .superRefine((v, ctx) => {
                    if (req("phone") && !v) {
                        ctx.addIssue({ code: "custom", message: "Enter your phone number" });
                        return;
                    }
                    if (v && !/^[0-9+\-\s()]{7,20}$/.test(v)) {
                        ctx.addIssue({ code: "custom", message: "Enter a valid phone number" });
                    }
                })
            : optional,
        gender: req("gender") ? required("Select an option") : optional,
        level: req("level") ? required("Select your level") : optional,
        department: req("department") ? required("Enter your department") : optional,
        matricNumber: req("matricNumber") ? required("Enter your matric number") : optional,
    };

    return z.object(shape);
}

function validateCustomFieldsClient(
    customFields: CustomField[],
    answers: CustomAnswersState,
    optionCounts: Record<string, Record<string, number>>,
): Record<string, string> {
    const errs: Record<string, string> = {};

    for (const field of customFields) {
        const val = answers[field.id];
        if (field.type === "checkboxes") {
            const arr = Array.isArray(val) ? val : [];
            if (field.required && arr.length === 0) {
                errs[field.id] = "Select at least one option";
                continue;
            }
            const fullOpt = (field.options ?? []).find(
                (o) => arr.includes(o.label) && o.quota && (optionCounts[field.id]?.[o.label] ?? 0) >= o.quota,
            );
            if (fullOpt) {
                errs[field.id] = `"${fullOpt.label}" is already full`;
            }
            continue;
        }

        const str = typeof val === "string" ? val.trim() : "";
        if (field.required && !str) {
            errs[field.id] = isOptionFieldType(field.type) ? "Select an option" : "This field is required";
            continue;
        }
        if (str && field.type === "number" && !Number.isFinite(Number(str))) {
            errs[field.id] = "Enter a valid number";
            continue;
        }
        if (str && isOptionFieldType(field.type)) {
            const opt = (field.options ?? []).find((o) => o.label === str);
            if (opt?.quota && (optionCounts[field.id]?.[opt.label] ?? 0) >= opt.quota) {
                errs[field.id] = `"${opt.label}" is already full`;
            }
        }
    }

    return errs;
}

function RegistrationView({
    event,
    slug,
    testEmailDomain,
    totalRegistered,
    optionCounts,
    onRefreshQuotas,
}: {
    event: EventRecord;
    slug: string;
    testEmailDomain: string | null;
    totalRegistered: number;
    optionCounts: Record<string, Record<string, number>>;
    onRefreshQuotas: () => Promise<void>;
}) {
    const user = useProfileStore((e) => e.user);
    const reduceMotion = useReducedMotion();
    const isAuthenticated = !!user;

    const [submitError, setSubmitError] = useState<string | null>(null);
    const [submitted, setSubmitted] = useState(false);
    // The ticket: the new registration's id, rendered as a QR for door check-in.
    const [ticket, setTicket] = useState<{ id: string; name: string } | null>(null);
    const [showLoginHint, setShowLoginHint] = useState(true);
    const [customAnswers, setCustomAnswers] = useState<CustomAnswersState>({});
    const [customErrors, setCustomErrors] = useState<Record<string, string>>({});

    const regConfig = useMemo(() => getRegistrationConfig(event.config), [event.config]);
    const customFields = useMemo(() => regConfig.customFields ?? [], [regConfig.customFields]);
    // People not on the database (unauthenticated on an open event) must always
    // provide a phone number, even if the event was saved before this became default.
    const effectiveFields = useMemo(
        () =>
            !event.is_exclusive && !isAuthenticated && !regConfig.fields.includes("phone")
                ? [...regConfig.fields, "phone"]
                : regConfig.fields,
        [event.is_exclusive, isAuthenticated, regConfig.fields],
    );
    const location = useMemo(() => getEventLocation(event.config), [event.config]);
    const eventDate = useMemo(() => parseEventDate(event.date), [event.date]);
    const levels = useMemo(() => levelOptionsFor(regConfig), [regConfig]);

    const windowState = getEventRegistrationWindowState(regConfig);
    const isAtCapacity = !!regConfig.capacity && totalRegistered >= regConfig.capacity;

    const defaultValues = useMemo<FormValues>(() => {
        if (!user?.profile) return EMPTY_VALUES;
        return {
            firstName: user.profile.firstName || "",
            lastName: user.profile.lastName || "",
            email: user.profile.email || "",
            phone: user.profile.phoneNumber || "",
            gender: user.profile.gender || "",
            level: user.academics?.currentLevel || "",
            department: user.academics?.department || "",
            matricNumber: user.academics?.matricNumber || "",
        };
    }, [user]);

    const {
        register,
        handleSubmit,
        reset,
        formState: { errors, isSubmitting },
    } = useForm<FormValues>({
        resolver: zodResolver(
            buildSchema(effectiveFields, regConfig, isAuthenticated, testEmailDomain),
        ) as Resolver<FormValues>,
        defaultValues,
    });

    // Profile arrives from the store after hydration; refill once it does.
    useEffect(() => {
        reset(defaultValues);
    }, [defaultValues, reset]);

    const collects = (field: FieldName) => effectiveFields.includes(field);
    const fieldRequired = (field: FieldName) =>
        isBuiltInFieldRequired(regConfig, field, !isAuthenticated && field === "phone");

    /** The ticket shows the name the SERVER registered (the roster's, for members-only). */
    const onRegistered = (data: unknown, typedName: string) => {
        const reg = data as { id?: string; first_name?: string; last_name?: string } | undefined;
        const name = [reg?.first_name, reg?.last_name].filter(Boolean).join(" ") || typedName;
        if (reg?.id) setTicket({ id: reg.id, name });
        setSubmitted(true);
    };

    const setCustomAnswer = (fieldId: string, value: string | string[]) => {
        setCustomAnswers((prev) => ({ ...prev, [fieldId]: value }));
        setCustomErrors((prev) => {
            if (!prev[fieldId]) return prev;
            const next = { ...prev };
            delete next[fieldId];
            return next;
        });
    };

    const validateCustomBeforeSubmit = (): boolean => {
        const errs = validateCustomFieldsClient(customFields, customAnswers, optionCounts);
        setCustomErrors(errs);
        return Object.keys(errs).length === 0;
    };

    const onSubmit = async (values: FormValues) => {
        setSubmitError(null);
        if (!validateCustomBeforeSubmit()) return;

        try {
            const result = await registerForEvent({
                event_id: event.id,
                first_name: values.firstName,
                last_name: values.lastName,
                email: values.email,
                phone_number: values.phone,
                gender: values.gender,
                level: values.level,
                department: values.department,
                matric_number: values.matricNumber,
                custom_answers: customAnswers,
            });

            if (result.success) {
                onRegistered(result.data, `${values.firstName} ${values.lastName}`.trim());
            } else {
                if ("quotaExceeded" in result && result.quotaExceeded) {
                    await onRefreshQuotas();
                }
                setSubmitError(result.error || "Registration failed. Please try again.");
            }
        } catch (err) {
            console.error("Registration failed:", err);
            setSubmitError("Something went wrong. Please check your connection and retry.");
        }
    };

    if (!regConfig.enabled || !event.is_active) {
        return (
            <Centered
                title="Registration closed"
                description={`Registration for ${event.title} is not open${
                    regConfig.enabled ? " at the moment" : " — no sign-up is needed"
                }.`}
                icon={<X className="h-8 w-8 text-slate-400" />}
            >
                <Link
                    href={`/events/${slug}`}
                    className="rounded-2xl bg-rcf-navy px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-rcf-navy-light"
                >
                    Event details
                </Link>
            </Centered>
        );
    }

    if (windowState === "upcoming" && regConfig.opensAt) {
        return (
            <Centered
                title="Registration not open yet"
                description={`Registration for ${event.title} opens on ${formatEventDateTime(parseEventDate(regConfig.opensAt))} ${EVENT_TIME_ZONE_LABEL}.`}
                icon={<Clock className="h-8 w-8 text-rcf-navy" />}
            >
                <Link
                    href={`/events/${slug}`}
                    className="rounded-2xl bg-rcf-navy px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-rcf-navy-light"
                >
                    Event details
                </Link>
            </Centered>
        );
    }

    if (windowState === "closed" || isAtCapacity) {
        return (
            <Centered
                title={isAtCapacity ? "Event is full" : "Registration closed"}
                description={
                    isAtCapacity
                        ? `${event.title} has reached its maximum capacity of ${regConfig.capacity} attendees.`
                        : `The registration deadline for ${event.title} has passed.`
                }
                icon={<X className="h-8 w-8 text-slate-400" />}
            >
                <Link
                    href={`/events/${slug}`}
                    className="rounded-2xl bg-rcf-navy px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-rcf-navy-light"
                >
                    Event details
                </Link>
            </Centered>
        );
    }

    if (submitted) {
        return (
            <Centered
                title="You're registered"
                description={`Your spot for ${event.title} is confirmed. See you there!`}
                icon={<CheckCircle2 className="h-8 w-8 text-emerald-600" />}
            >
                {ticket && (
                    <figure className="mb-2 rounded-2xl border border-dashed border-slate-300 p-4">
                        <div className="mx-auto w-fit rounded-xl bg-white p-2">
                            <QRCode
                                value={ticket.id}
                                size={168}
                                level="Q"
                                fgColor="currentColor"
                                className="text-rcf-navy"
                                aria-label="Your ticket QR code"
                            />
                        </div>
                        <figcaption className="mt-3 space-y-1 text-center">
                            <p className="text-sm font-bold text-slate-900">{ticket.name}</p>
                            <p className="text-xs leading-relaxed text-slate-500">
                                Your ticket. Screenshot it and show it at the door. Lost it? The
                                team can find you by your phone number or email.
                            </p>
                        </figcaption>
                    </figure>
                )}
                {regConfig.confirmationMessage && (
                    <div className="mb-2 rounded-2xl bg-rcf-navy/5 px-4 py-3 text-left text-xs leading-relaxed whitespace-pre-wrap text-slate-700">
                        {regConfig.confirmationMessage}
                    </div>
                )}
                <Link
                    href={`/events/${slug}`}
                    className="rounded-2xl bg-rcf-navy px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-rcf-navy-light"
                >
                    Event details
                </Link>
                <Link
                    href="/events"
                    className="rounded-2xl border border-slate-200 px-6 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                >
                    All events
                </Link>
            </Centered>
        );
    }

    return (
        <div className="min-h-screen bg-slate-50">
            {/* Event summary — a header on mobile, a side rail from lg up */}
            <div className="lg:flex lg:min-h-screen">
                <aside className="bg-rcf-navy px-4 pt-safe pb-6 text-white sm:px-6 lg:w-2/5 lg:max-w-md lg:shrink-0 lg:px-10 lg:py-10">
                    <div className="mx-auto max-w-lg lg:mx-0">
                        <div className="flex items-center justify-between gap-4 pt-4 lg:pt-0">
                            <Link
                                href={`/events/${slug}`}
                                className="inline-flex items-center gap-2 rounded-xl px-2 py-1.5 text-sm font-semibold text-white/70 transition-colors hover:bg-white/10 hover:text-white"
                            >
                                <ArrowLeft className="h-4 w-4" />
                                Back
                            </Link>
                            <Logo width={72} variant="white" />
                        </div>

                        <p className="mt-6 text-xs font-semibold tracking-wide text-rcf-gold uppercase">
                            Registration
                        </p>
                        <h1 className="mt-2 text-2xl leading-tight font-bold text-balance lg:text-3xl">
                            {event.title}
                        </h1>

                        <dl className="mt-5 space-y-3 text-sm text-white/80">
                            <div className="flex items-start gap-3">
                                <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-rcf-gold" />
                                <div>
                                    <dt className="sr-only">Date</dt>
                                    <dd>{formatEventDate(eventDate)}</dd>
                                </div>
                            </div>
                            <div className="flex items-start gap-3">
                                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-rcf-gold" />
                                <div>
                                    <dt className="sr-only">Time</dt>
                                    <dd>
                                        {formatEventTime(eventDate)} {EVENT_TIME_ZONE_LABEL}
                                    </dd>
                                </div>
                            </div>
                            <div className="flex items-start gap-3">
                                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-rcf-gold" />
                                <div>
                                    <dt className="sr-only">Location</dt>
                                    <dd>
                                        {location ? location.venue : "Venue to be announced"}
                                        {location?.address && (
                                            <span className="mt-0.5 block text-white/60">
                                                {location.address}
                                            </span>
                                        )}
                                    </dd>
                                </div>
                            </div>
                        </dl>

                        {regConfig.capacity && (
                            <p className="mt-5 inline-flex items-center rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white/90">
                                {Math.max(0, regConfig.capacity - totalRegistered)} spot
                                {regConfig.capacity - totalRegistered === 1 ? "" : "s"} remaining
                            </p>
                        )}
                    </div>
                </aside>

                <main className="flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
                    <motion.div
                        initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.25 }}
                        className="mx-auto max-w-lg"
                    >
                        {event.is_exclusive ? (
                            <MemberRegistration
                                eventId={event.id}
                                collectsPhone={collects("phone")}
                                signedInName={
                                    isAuthenticated && user?.profile
                                        ? `${user.profile.firstName ?? ""} ${user.profile.lastName ?? ""}`.trim()
                                        : null
                                }
                                customFields={customFields}
                                customAnswers={customAnswers}
                                customErrors={customErrors}
                                optionCounts={optionCounts}
                                onCustomChange={setCustomAnswer}
                                onValidateCustom={validateCustomBeforeSubmit}
                                onRefreshQuotas={onRefreshQuotas}
                                onRegistered={onRegistered}
                            />
                        ) : (
                            <>
                                <h2 className="text-xl font-bold text-slate-900">Your details</h2>
                                <p className="mt-1 text-sm text-slate-500">
                                    Fill in your details below to complete registration.
                                </p>

                                {!isAuthenticated && showLoginHint && (
                                    <div className="mt-5 flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4">
                                        <LogIn className="mt-0.5 h-5 w-5 shrink-0 text-rcf-navy" />
                                        <div className="flex-1">
                                            <p className="text-sm font-semibold text-slate-900">
                                                Already a member?
                                            </p>
                                            <p className="mt-0.5 text-sm text-slate-500">
                                                Log in and we&apos;ll fill this in for you.
                                            </p>
                                            <div className="mt-3 flex gap-2">
                                                <Link
                                                    href={`/login?returnUrl=/events/${slug}/register`}
                                                    className="rounded-xl bg-rcf-navy px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-rcf-navy-light"
                                                >
                                                    Log in
                                                </Link>
                                                <button
                                                    type="button"
                                                    onClick={() => setShowLoginHint(false)}
                                                    className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-500 hover:text-slate-900"
                                                >
                                                    Dismiss
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {submitError && (
                                    <div
                                        role="alert"
                                        className="mt-5 flex items-start gap-3 rounded-2xl border border-red-100 bg-red-50 p-4"
                                    >
                                        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                                        <p className="text-sm font-medium text-red-700">{submitError}</p>
                                    </div>
                                )}

                                <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-5" noValidate>
                                    <div className="grid gap-5 sm:grid-cols-2">
                                        {collects("firstName") && (
                                            <Field
                                                id="firstName"
                                                label="First name"
                                                error={errors.firstName?.message}
                                            >
                                                <input
                                                    id="firstName"
                                                    autoComplete="given-name"
                                                    className={inputClass(!!errors.firstName)}
                                                    placeholder="Grace"
                                                    {...register("firstName")}
                                                />
                                            </Field>
                                        )}

                                        {collects("lastName") && (
                                            <Field
                                                id="lastName"
                                                label="Last name"
                                                error={errors.lastName?.message}
                                            >
                                                <input
                                                    id="lastName"
                                                    autoComplete="family-name"
                                                    className={inputClass(!!errors.lastName)}
                                                    placeholder="Adeyemi"
                                                    {...register("lastName")}
                                                />
                                            </Field>
                                        )}

                                        {collects("email") && (
                                            <Field
                                                id="email"
                                                label={fieldRequired("email") ? "Email address" : "Email address (optional)"}
                                                error={errors.email?.message}
                                                className="sm:col-span-2"
                                            >
                                                <input
                                                    id="email"
                                                    type="email"
                                                    inputMode="email"
                                                    autoComplete="email"
                                                    className={inputClass(!!errors.email)}
                                                    placeholder="you@example.com"
                                                    {...register("email")}
                                                />
                                            </Field>
                                        )}

                                        {collects("phone") && (
                                            <Field
                                                id="phone"
                                                label={fieldRequired("phone") ? "Phone number" : "Phone number (optional)"}
                                                error={errors.phone?.message}
                                            >
                                                <input
                                                    id="phone"
                                                    type="tel"
                                                    inputMode="tel"
                                                    autoComplete="tel"
                                                    className={inputClass(!!errors.phone)}
                                                    placeholder="080..."
                                                    {...register("phone")}
                                                />
                                            </Field>
                                        )}

                                        {collects("gender") && (
                                            <Field
                                                id="gender"
                                                label={fieldRequired("gender") ? "Gender" : "Gender (optional)"}
                                                error={errors.gender?.message}
                                            >
                                                <select
                                                    id="gender"
                                                    className={inputClass(!!errors.gender)}
                                                    {...register("gender")}
                                                >
                                                    <option value="">Select</option>
                                                    {GENDER_OPTIONS.map((o) => (
                                                        <option key={o.value} value={o.value}>
                                                            {o.fellowshipLabel}
                                                        </option>
                                                    ))}
                                                </select>
                                            </Field>
                                        )}

                                        {collects("level") && (
                                            <Field
                                                id="level"
                                                label={fieldRequired("level") ? "Level / status" : "Level / status (optional)"}
                                                error={errors.level?.message}
                                            >
                                                <select
                                                    id="level"
                                                    className={inputClass(!!errors.level)}
                                                    {...register("level")}
                                                >
                                                    <option value="">Select</option>
                                                    {levels.map((lvl) => (
                                                        <option key={lvl} value={lvl}>
                                                            {lvl}
                                                        </option>
                                                    ))}
                                                </select>
                                            </Field>
                                        )}

                                        {collects("department") && (
                                            <Field
                                                id="department"
                                                label={fieldRequired("department") ? "Department" : "Department (optional)"}
                                                error={errors.department?.message}
                                            >
                                                <input
                                                    id="department"
                                                    className={inputClass(!!errors.department)}
                                                    placeholder="Computer Science"
                                                    {...register("department")}
                                                />
                                            </Field>
                                        )}

                                        {collects("matricNumber") && (
                                            <Field
                                                id="matricNumber"
                                                label={fieldRequired("matricNumber") ? "Matric number" : "Matric number (optional)"}
                                                error={errors.matricNumber?.message}
                                            >
                                                <input
                                                    id="matricNumber"
                                                    className={inputClass(!!errors.matricNumber)}
                                                    placeholder="CSC/20/1234"
                                                    {...register("matricNumber")}
                                                />
                                            </Field>
                                        )}
                                    </div>

                                    {customFields.length > 0 && (
                                        <CustomFieldsSection
                                            fields={customFields}
                                            answers={customAnswers}
                                            errors={customErrors}
                                            optionCounts={optionCounts}
                                            onChange={setCustomAnswer}
                                        />
                                    )}

                                    <button
                                        type="submit"
                                        disabled={isSubmitting}
                                        className="flex w-full items-center justify-center gap-2 rounded-2xl bg-rcf-navy px-6 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-rcf-navy-light disabled:cursor-not-allowed disabled:opacity-60"
                                    >
                                        {isSubmitting ? (
                                            <>
                                                <Loader2 className="h-4 w-4 animate-spin" />
                                                Submitting...
                                            </>
                                        ) : (
                                            "Complete registration"
                                        )}
                                    </button>

                                    <p className="pb-safe text-center text-xs text-slate-400">
                                        Your details are used only for this event.
                                    </p>
                                </form>
                            </>
                        )}
                    </motion.div>
                </main>
            </div>
        </div>
    );
}

/* -------------------------------------------------------------------------- */
/* Custom fields renderer (supports option quotas + greyed-out full choices)   */
/* -------------------------------------------------------------------------- */

function CustomFieldsSection({
    fields,
    answers,
    errors,
    optionCounts,
    onChange,
}: {
    fields: CustomField[];
    answers: CustomAnswersState;
    errors: Record<string, string>;
    optionCounts: Record<string, Record<string, number>>;
    onChange: (fieldId: string, value: string | string[]) => void;
}) {
    return (
        <div className="space-y-5 border-t border-slate-200/80 pt-5">
            {fields.map((field) => {
                const err = errors[field.id];
                const rawVal = answers[field.id];
                const labelText = field.required ? field.label : `${field.label} (optional)`;

                if (field.type === "textarea") {
                    return (
                        <Field
                            key={field.id}
                            id={`cf-${field.id}`}
                            label={labelText}
                            hint={field.helpText}
                            error={err}
                        >
                            <textarea
                                id={`cf-${field.id}`}
                                rows={3}
                                value={typeof rawVal === "string" ? rawVal : ""}
                                onChange={(e) => onChange(field.id, e.target.value)}
                                placeholder={field.placeholder}
                                className={`${inputClass(!!err)} resize-y`}
                            />
                        </Field>
                    );
                }

                if (field.type === "number") {
                    return (
                        <Field
                            key={field.id}
                            id={`cf-${field.id}`}
                            label={labelText}
                            hint={field.helpText}
                            error={err}
                        >
                            <input
                                id={`cf-${field.id}`}
                                type="number"
                                value={typeof rawVal === "string" ? rawVal : ""}
                                onChange={(e) => onChange(field.id, e.target.value)}
                                placeholder={field.placeholder}
                                className={inputClass(!!err)}
                            />
                        </Field>
                    );
                }

                if (field.type === "select") {
                    const selected = typeof rawVal === "string" ? rawVal : "";
                    return (
                        <Field
                            key={field.id}
                            id={`cf-${field.id}`}
                            label={labelText}
                            hint={field.helpText}
                            error={err}
                        >
                            <select
                                id={`cf-${field.id}`}
                                value={selected}
                                onChange={(e) => onChange(field.id, e.target.value)}
                                className={inputClass(!!err)}
                            >
                                <option value="">Select an option</option>
                                {(field.options ?? []).map((opt) => {
                                    const used = optionCounts[field.id]?.[opt.label] ?? 0;
                                    const isFull = !!opt.quota && used >= opt.quota;
                                    const remaining = opt.quota ? Math.max(0, opt.quota - used) : null;
                                    return (
                                        <option
                                            key={opt.label}
                                            value={opt.label}
                                            disabled={isFull}
                                        >
                                            {opt.label}
                                            {isFull
                                                ? " — Full"
                                                : remaining !== null
                                                    ? ` (${remaining} left)`
                                                    : ""}
                                        </option>
                                    );
                                })}
                            </select>
                        </Field>
                    );
                }

                if (field.type === "radio") {
                    const selected = typeof rawVal === "string" ? rawVal : "";
                    return (
                        <fieldset key={field.id} className="space-y-2">
                            <legend className="block text-xs font-semibold tracking-wide text-slate-500 uppercase">
                                {labelText}
                            </legend>
                            {field.helpText && (
                                <p className="text-xs text-slate-500">{field.helpText}</p>
                            )}
                            <div className="space-y-2">
                                {(field.options ?? []).map((opt) => {
                                    const used = optionCounts[field.id]?.[opt.label] ?? 0;
                                    const isFull = !!opt.quota && used >= opt.quota;
                                    const remaining = opt.quota ? Math.max(0, opt.quota - used) : null;
                                    const isPicked = selected === opt.label;
                                    return (
                                        <label
                                            key={opt.label}
                                            className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm transition-colors ${
                                                isFull
                                                    ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 opacity-65"
                                                    : isPicked
                                                        ? "cursor-pointer border-rcf-navy bg-rcf-navy/5 font-semibold text-rcf-navy"
                                                        : "cursor-pointer border-slate-200 bg-white text-slate-800 hover:border-slate-300"
                                            }`}
                                        >
                                            <span className="flex min-w-0 items-center gap-3">
                                                <input
                                                    type="radio"
                                                    name={`cf-${field.id}`}
                                                    value={opt.label}
                                                    disabled={isFull}
                                                    checked={isPicked}
                                                    onChange={() => onChange(field.id, opt.label)}
                                                    className="h-4 w-4 accent-rcf-navy disabled:cursor-not-allowed"
                                                />
                                                <span className="truncate">{opt.label}</span>
                                            </span>
                                            {isFull ? (
                                                <span className="shrink-0 rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] font-bold text-slate-500">
                                                    Full
                                                </span>
                                            ) : remaining !== null ? (
                                                <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 tabular-nums">
                                                    {remaining} left
                                                </span>
                                            ) : null}
                                        </label>
                                    );
                                })}
                            </div>
                            {err && (
                                <p className="text-xs font-medium text-red-600" role="alert">
                                    {err}
                                </p>
                            )}
                        </fieldset>
                    );
                }

                if (field.type === "checkboxes") {
                    const picked = Array.isArray(rawVal) ? rawVal : [];
                    return (
                        <fieldset key={field.id} className="space-y-2">
                            <legend className="block text-xs font-semibold tracking-wide text-slate-500 uppercase">
                                {labelText}
                            </legend>
                            {field.helpText && (
                                <p className="text-xs text-slate-500">{field.helpText}</p>
                            )}
                            <div className="space-y-2">
                                {(field.options ?? []).map((opt) => {
                                    const used = optionCounts[field.id]?.[opt.label] ?? 0;
                                    const isFull = !!opt.quota && used >= opt.quota;
                                    const remaining = opt.quota ? Math.max(0, opt.quota - used) : null;
                                    const checked = picked.includes(opt.label);
                                    return (
                                        <label
                                            key={opt.label}
                                            className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm transition-colors ${
                                                isFull && !checked
                                                    ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 opacity-65"
                                                    : checked
                                                        ? "cursor-pointer border-rcf-navy bg-rcf-navy/5 font-semibold text-rcf-navy"
                                                        : "cursor-pointer border-slate-200 bg-white text-slate-800 hover:border-slate-300"
                                            }`}
                                        >
                                            <span className="flex min-w-0 items-center gap-3">
                                                <input
                                                    type="checkbox"
                                                    disabled={isFull && !checked}
                                                    checked={checked}
                                                    onChange={() => {
                                                        if (checked) {
                                                            onChange(
                                                                field.id,
                                                                picked.filter((v) => v !== opt.label),
                                                            );
                                                        } else {
                                                            onChange(field.id, [...picked, opt.label]);
                                                        }
                                                    }}
                                                    className="sr-only"
                                                />
                                                <span
                                                    aria-hidden="true"
                                                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                                        checked
                                                            ? "border-rcf-navy bg-rcf-navy text-white"
                                                            : isFull
                                                                ? "border-slate-300 bg-slate-200"
                                                                : "border-slate-300 bg-white"
                                                    }`}
                                                >
                                                    {checked && <Check className="h-3 w-3" />}
                                                </span>
                                                <span className="truncate">{opt.label}</span>
                                            </span>
                                            {isFull ? (
                                                <span className="shrink-0 rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] font-bold text-slate-500">
                                                    Full
                                                </span>
                                            ) : remaining !== null ? (
                                                <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 tabular-nums">
                                                    {remaining} left
                                                </span>
                                            ) : null}
                                        </label>
                                    );
                                })}
                            </div>
                            {err && (
                                <p className="text-xs font-medium text-red-600" role="alert">
                                    {err}
                                </p>
                            )}
                        </fieldset>
                    );
                }

                // Default: short text
                return (
                    <Field
                        key={field.id}
                        id={`cf-${field.id}`}
                        label={labelText}
                        hint={field.helpText}
                        error={err}
                    >
                        <input
                            id={`cf-${field.id}`}
                            type="text"
                            value={typeof rawVal === "string" ? rawVal : ""}
                            onChange={(e) => onChange(field.id, e.target.value)}
                            placeholder={field.placeholder}
                            className={inputClass(!!err)}
                        />
                    </Field>
                );
            })}
        </div>
    );
}

/* -------------------------------------------------------------------------- */
/* Members-only (exclusive) events                                             */
/* -------------------------------------------------------------------------- */

const memberSchema = z.object({
    levelToken: z
        .string()
        .trim()
        .min(1, "Enter your level token")
        .refine((v) => parseLevelTokenInput(v) !== null, "That doesn't look like a level token, e.g. RCF-7KX2P"),
    email: z
        .string()
        .trim()
        .min(1, "Enter your email address")
        .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, "Enter a valid email address"),
    phone: z
        .string()
        .trim()
        .refine((v) => !v || /^[0-9+\-\s()]{7,20}$/.test(v), "Enter a valid phone number")
        .optional(),
});
type MemberValues = z.infer<typeof memberSchema>;

/**
 * Registration for an event only fellowship members may attend.
 * Profile fields come from the roster; any custom questions configured for the
 * event are still collected here.
 */
function MemberRegistration({
    eventId,
    collectsPhone,
    signedInName,
    customFields,
    customAnswers,
    customErrors,
    optionCounts,
    onCustomChange,
    onValidateCustom,
    onRefreshQuotas,
    onRegistered,
}: {
    eventId: string;
    collectsPhone: boolean;
    signedInName: string | null;
    customFields: CustomField[];
    customAnswers: CustomAnswersState;
    customErrors: Record<string, string>;
    optionCounts: Record<string, Record<string, number>>;
    onCustomChange: (fieldId: string, value: string | string[]) => void;
    onValidateCustom: () => boolean;
    onRefreshQuotas: () => Promise<void>;
    onRegistered: (data: unknown, typedName: string) => void;
}) {
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [registering, setRegistering] = useState(false);
    const {
        register,
        handleSubmit,
        formState: { errors, isSubmitting },
    } = useForm<MemberValues>({
        resolver: zodResolver(memberSchema),
        defaultValues: { levelToken: "", email: "", phone: "" },
    });

    const submit = async (values?: MemberValues) => {
        setSubmitError(null);
        if (!onValidateCustom()) return;

        try {
            const result = await registerForEvent({
                event_id: eventId,
                level_token: values?.levelToken,
                email: values?.email,
                phone_number: values?.phone,
                custom_answers: customAnswers,
            });
            if (result.success) {
                onRegistered(result.data, signedInName ?? "");
            } else {
                if ("quotaExceeded" in result && result.quotaExceeded) {
                    await onRefreshQuotas();
                }
                setSubmitError(result.error || "Registration failed. Please try again.");
            }
        } catch {
            setSubmitError("Something went wrong. Please check your connection and retry.");
        }
    };

    const errorBox = submitError && (
        <div role="alert" className="mt-5 flex items-start gap-3 rounded-2xl border border-red-100 bg-red-50 p-4">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
            <p className="text-sm font-medium text-red-700">{submitError}</p>
        </div>
    );

    const heading = (
        <>
            <p className="inline-flex items-center gap-1.5 rounded-full bg-rcf-navy/5 px-3 py-1 text-xs font-semibold text-rcf-navy">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Members only
            </p>
            <h2 className="mt-3 text-xl font-bold text-slate-900">Confirm you&apos;re a member</h2>
        </>
    );

    // A signed-in leader: the session already says who they are.
    if (signedInName) {
        return (
            <div>
                {heading}
                <p className="mt-1 text-sm text-slate-500">
                    You&apos;re signed in as <span className="font-semibold text-slate-700">{signedInName}</span>.
                    We&apos;ll register you with the details on your member record.
                </p>
                {errorBox}
                {customFields.length > 0 && (
                    <div className="mt-6">
                        <CustomFieldsSection
                            fields={customFields}
                            answers={customAnswers}
                            errors={customErrors}
                            optionCounts={optionCounts}
                            onChange={onCustomChange}
                        />
                    </div>
                )}
                <SubmitButton
                    busy={registering}
                    onClick={async () => {
                        if (registering) return;
                        setRegistering(true);
                        await submit();
                        setRegistering(false);
                    }}
                    label="Register me"
                />
            </div>
        );
    }

    return (
        <div>
            {heading}
            <p className="mt-1 text-sm leading-relaxed text-slate-500">
                Enter your level token (your level coordinator shares it, e.g. <span className="font-mono">RCF-7KX2P</span>)
                and the email on your member record. We&apos;ll register you with your recorded details.
            </p>
            {errorBox}

            <form onSubmit={handleSubmit(submit)} className="mt-6 space-y-5" noValidate>
                <Field id="levelToken" label="Level token" error={errors.levelToken?.message}>
                    <input
                        id="levelToken"
                        autoComplete="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                        aria-invalid={!!errors.levelToken}
                        className={`${inputClass(!!errors.levelToken)} font-mono uppercase`}
                        placeholder="RCF-7KX2P"
                        {...register("levelToken")}
                    />
                </Field>

                <Field id="memberEmail" label="Email on your member record" error={errors.email?.message}>
                    <input
                        id="memberEmail"
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        aria-invalid={!!errors.email}
                        className={inputClass(!!errors.email)}
                        placeholder="you@example.com"
                        {...register("email")}
                    />
                </Field>

                {collectsPhone && (
                    <Field id="memberPhone" label="Phone number (if not on your record)" error={errors.phone?.message}>
                        <input
                            id="memberPhone"
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel"
                            aria-invalid={!!errors.phone}
                            className={inputClass(!!errors.phone)}
                            placeholder="080..."
                            {...register("phone")}
                        />
                    </Field>
                )}

                {customFields.length > 0 && (
                    <CustomFieldsSection
                        fields={customFields}
                        answers={customAnswers}
                        errors={customErrors}
                        optionCounts={optionCounts}
                        onChange={onCustomChange}
                    />
                )}

                <SubmitButton busy={isSubmitting} label="Complete registration" />

                <p className="pb-safe text-center text-xs text-slate-400">
                    Not a member yet? This event is for members of the fellowship. Ask your
                    level coordinator about joining.
                </p>
            </form>
        </div>
    );
}

function SubmitButton({ busy, label, onClick }: { busy: boolean; label: string; onClick?: () => void }) {
    return (
        <button
            type={onClick ? "button" : "submit"}
            onClick={onClick}
            disabled={busy}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-rcf-navy px-6 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-rcf-navy-light focus:outline-none focus-visible:ring-4 focus-visible:ring-rcf-navy/30 disabled:cursor-not-allowed disabled:opacity-60"
        >
            {busy ? (
                <>
                    <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    Registering…
                </>
            ) : (
                label
            )}
        </button>
    );
}

/* -------------------------------------------------------------------------- */
/* Small building blocks                                                       */
/* -------------------------------------------------------------------------- */

function inputClass(hasError: boolean) {
    return `w-full rounded-2xl border bg-white px-4 py-3 text-sm font-medium text-slate-900 outline-none transition-all placeholder:text-slate-400 focus:ring-4 ${
        hasError
            ? "border-red-300 focus:border-red-500 focus:ring-red-500/10"
            : "border-slate-200 focus:border-rcf-navy focus:ring-rcf-navy/10"
    }`;
}

function Field({
    id,
    label,
    hint,
    error,
    className = "",
    children,
}: {
    id: string;
    label: string;
    hint?: string;
    error?: string;
    className?: string;
    children: React.ReactNode;
}) {
    return (
        <div className={`space-y-1.5 ${className}`}>
            <label
                htmlFor={id}
                className="block text-xs font-semibold tracking-wide text-slate-500 uppercase"
            >
                {label}
            </label>
            {hint && <p className="text-xs text-slate-500">{hint}</p>}
            {children}
            {error && (
                <p className="text-xs font-medium text-red-600" role="alert">
                    {error}
                </p>
            )}
        </div>
    );
}

function Centered({
    title,
    description,
    icon,
    children,
}: {
    title: string;
    description: string;
    icon: React.ReactNode;
    children?: React.ReactNode;
}) {
    return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
            <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-8 text-center">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-50">
                    {icon}
                </div>
                <h1 className="mt-5 text-xl font-bold text-slate-900">{title}</h1>
                <p className="mt-2 text-sm leading-relaxed text-slate-500">{description}</p>
                <div className="mt-6 flex flex-col gap-2">{children}</div>
            </div>
        </div>
    );
}
