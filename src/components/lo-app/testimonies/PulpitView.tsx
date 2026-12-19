"use client";

import { useMemo, useState } from "react";
import { BookOpen, Calendar, Check, Copy, Download, FileText, Loader2, X } from "lucide-react";
import { FilterDropdown, type FilterDropdownOption } from "./FilterDropdown";
import { exportTestimoniesBulkAction } from "@/app/lo-app/testimonies/actions";
import { exportTestimoniesFile, type TestimonyExportFormat } from "@/lib/testimony-export";
import { TESTIMONY_CATEGORIES, type Testimony } from "@/lib/testimonies";
import type { TestimonyCycles, TestimonyCycleId, CycleRange } from "@/lib/testimony-cycle";

interface PulpitViewProps {
    items: Testimony[];
    cycle: TestimonyCycleId;
    cycles: TestimonyCycles;
    cycleCounts?: Record<TestimonyCycleId, number>;
    onCycleChange?: (cycle: TestimonyCycleId) => void;
    onClose: () => void;
    onNotify?: (type: "success" | "error", message: string) => void;
}

function categoryLabel(cat: string) {
    return TESTIMONY_CATEGORIES.find((c) => c.id === cat)?.label ?? cat;
}

export function PulpitView({
    items,
    cycle,
    cycles,
    cycleCounts,
    onCycleChange,
    onClose,
    onNotify,
}: PulpitViewProps) {
    const [readIds, setReadIds] = useState<Record<string, boolean>>({});
    const [exportingMode, setExportingMode] = useState<TestimonyExportFormat | null>(null);

    const cycleOptions = useMemo<FilterDropdownOption<TestimonyCycleId>[]>(
        () =>
            cycles.allCycles.map((c: CycleRange) => ({
                value: c.id,
                label: c.label,
                subLabel: c.sundayLabel,
                count: cycleCounts?.[c.id],
            })),
        [cycles, cycleCounts],
    );

    const approvedItems = items.filter((t) => t.status === "approved");

    const handleBulkExport = async (mode: TestimonyExportFormat) => {
        if (exportingMode) return;
        setExportingMode(mode);
        try {
            const res = await exportTestimoniesBulkAction({ cycle });
            const list = res.success ? res.data : approvedItems;
            if (!res.success && approvedItems.length === 0) {
                onNotify?.("error", res.error || "No published testimonies to export");
                return;
            }
            if (list.length === 0) {
                onNotify?.("error", "No published testimonies in this cycle to export");
                return;
            }

            const activeCycleInfo = cycles.allCycles.find((c: CycleRange) => c.id === cycle);
            await exportTestimoniesFile(mode, list, activeCycleInfo);
            onNotify?.(
                "success",
                mode === "copy"
                    ? `Copied ${list.length} testimonies to clipboard!`
                    : `Exported ${list.length} testimonies (.${mode})`,
            );
        } catch {
            onNotify?.("error", "Couldn't export testimonies. Please try again.");
        } finally {
            setExportingMode(null);
        }
    };

    return (
        <div className="space-y-4">
            {/* Pulpit Top Banner */}
            <div className="rounded-2xl bg-rcf-navy p-4 text-white shadow-md">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rcf-gold text-rcf-navy shadow-sm">
                            <BookOpen className="h-5 w-5" />
                        </div>
                        <div>
                            <h3 className="text-base font-bold text-white">Pulpit Reading View</h3>
                            <p className="text-xs text-white/70">
                                High-contrast cards for Sunday service altar readings
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            disabled={!!exportingMode}
                            onClick={() => void handleBulkExport("copy")}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-rcf-gold px-3 text-xs font-bold text-rcf-navy shadow-sm transition-transform active:scale-95 hover:bg-yellow-400 disabled:opacity-60"
                        >
                            {exportingMode === "copy" ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
                            ) : (
                                <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>Copy all</span>
                        </button>
                        <button
                            type="button"
                            disabled={!!exportingMode}
                            onClick={() => void handleBulkExport("txt")}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-60"
                        >
                            {exportingMode === "txt" ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
                            ) : (
                                <FileText className="h-3.5 w-3.5" />
                            )}
                            <span>Script (.txt)</span>
                        </button>
                        <button
                            type="button"
                            disabled={!!exportingMode}
                            onClick={() => void handleBulkExport("csv")}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-60"
                        >
                            {exportingMode === "csv" ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
                            ) : (
                                <Download className="h-3.5 w-3.5" />
                            )}
                            <span>Excel (.csv)</span>
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/20"
                            aria-label="Exit pulpit mode"
                        >
                            <X className="h-4 w-4" />
                            <span>Exit</span>
                        </button>
                    </div>
                </div>

                {/* Cycle Switcher inside Pulpit View */}
                {onCycleChange && (
                    <div className="mt-4 border-t border-white/10 pt-3">
                        <FilterDropdown
                            id="pulpit-cycle-filter"
                            label="Sunday reading cycle"
                            icon={<Calendar className="h-3.5 w-3.5" />}
                            value={cycle}
                            options={cycleOptions}
                            onChange={onCycleChange}
                            variant="navy"
                            className="w-full sm:max-w-xs"
                        />
                    </div>
                )}
            </div>

            {/* Testimonies Reading Cards */}
            {approvedItems.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center">
                    <BookOpen className="mx-auto h-8 w-8 text-slate-300" aria-hidden="true" />
                    <p className="mt-3 text-sm font-medium text-slate-500">
                        No published testimonies in this cycle to read.
                    </p>
                </div>
            ) : (
                <ul className="space-y-4">
                    {approvedItems.map((item, idx) => {
                        const isRead = !!readIds[item.id];
                        return (
                            <li
                                key={item.id}
                                className={`rounded-2xl border p-5 transition-all duration-200 ${
                                    isRead
                                        ? "border-emerald-300 bg-emerald-50/90 ring-2 ring-emerald-400/40 shadow-xs"
                                        : "border-slate-200/90 bg-white shadow-sm hover:border-slate-300"
                                }`}
                            >
                                <div className="mb-2 flex items-start justify-between gap-3">
                                    <div className="flex items-start gap-2.5">
                                        <span
                                            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                                                isRead
                                                    ? "bg-emerald-600 text-white"
                                                    : "bg-rcf-navy/10 text-rcf-navy"
                                            }`}
                                        >
                                            {idx + 1}
                                        </span>
                                        <div>
                                            <h4
                                                className={`text-base font-bold sm:text-lg leading-snug ${
                                                    isRead ? "text-emerald-950" : "text-slate-900"
                                                }`}
                                            >
                                                {item.title}
                                            </h4>
                                            {isRead && (
                                                <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-emerald-800">
                                                    <Check className="h-3 w-3 text-emerald-700" />
                                                    Read Aloud
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() =>
                                            setReadIds((prev) => ({
                                                ...prev,
                                                [item.id]: !prev[item.id],
                                            }))
                                        }
                                        className={`inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
                                            isRead
                                                ? "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs"
                                                : "border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50"
                                        }`}
                                    >
                                        <Check className="h-3.5 w-3.5" />
                                        <span>{isRead ? "Marked Read" : "Mark as Read"}</span>
                                    </button>
                                </div>

                                {item.scriptureReference && (
                                    <p
                                        className={`mb-3 text-xs font-semibold italic ${
                                            isRead ? "text-emerald-800" : "text-rcf-gold"
                                        }`}
                                    >
                                        📖 {item.scriptureReference}
                                    </p>
                                )}

                                <p
                                    className={`text-sm sm:text-base font-medium leading-relaxed whitespace-pre-wrap ${
                                        isRead ? "text-emerald-900/90" : "text-slate-800"
                                    }`}
                                >
                                    {item.body}
                                </p>

                                <div
                                    className={`mt-4 flex items-center justify-between border-t pt-3 text-xs ${
                                        isRead
                                            ? "border-emerald-200 text-emerald-800"
                                            : "border-slate-100 text-slate-500"
                                    }`}
                                >
                                    <span className="inline-flex flex-wrap items-center gap-1.5">
                                        Shared by:{" "}
                                        <strong className={isRead ? "text-emerald-950 font-bold" : "text-slate-900"}>
                                            {item.isAnonymous ? "Anonymous Member" : item.authorName}
                                        </strong>
                                        {item.isGuest && (
                                            <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-slate-700 uppercase">
                                                Guest
                                            </span>
                                        )}
                                    </span>
                                    <span
                                        className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                                            isRead
                                                ? "bg-emerald-100 text-emerald-800"
                                                : "bg-slate-100 text-slate-600"
                                        }`}
                                    >
                                        {categoryLabel(item.category)}
                                    </span>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}
