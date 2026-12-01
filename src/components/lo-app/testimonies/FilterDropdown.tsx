"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface FilterDropdownOption<T extends string> {
    value: T;
    label: string;
    subLabel?: string;
    count?: number;
}

interface FilterDropdownProps<T extends string> {
    id?: string;
    label: string;
    value: T;
    options: FilterDropdownOption<T>[];
    onChange: (value: T) => void;
    icon?: ReactNode;
    align?: "left" | "right";
    variant?: "light" | "navy";
    activeHighlight?: boolean;
    className?: string;
}

export function FilterDropdown<T extends string>({
    id,
    label,
    value,
    options,
    onChange,
    icon,
    align = "left",
    variant = "light",
    activeHighlight = false,
    className = "",
}: FilterDropdownProps<T>) {
    const [open, setOpen] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);
    const generatedId = useId();
    const buttonId = id ?? generatedId;
    const listboxId = `${buttonId}-listbox`;

    const selected = options.find((opt) => opt.value === value) ?? options[0];

    useEffect(() => {
        if (!open) return;

        const handlePointerDown = (e: PointerEvent) => {
            if (!containerRef.current?.contains(e.target as Node)) {
                setOpen(false);
            }
        };

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setOpen(false);
            }
        };

        document.addEventListener("pointerdown", handlePointerDown);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("pointerdown", handlePointerDown);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [open]);

    const isNavy = variant === "navy";

    const triggerClass = isNavy
        ? "border-white/20 bg-white/10 text-white hover:bg-white/15 focus-visible:ring-rcf-gold"
        : open
            ? "border-rcf-navy bg-white ring-4 ring-rcf-navy/10"
            : activeHighlight
                ? "border-rcf-navy/40 bg-rcf-navy/[0.03] hover:border-rcf-navy/60"
                : "border-slate-200 bg-white hover:border-slate-300";

    return (
        <div
            ref={containerRef}
            className={`relative ${open ? "z-20" : ""} ${className}`}
        >
            <button
                id={buttonId}
                type="button"
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-controls={open ? listboxId : undefined}
                aria-label={`${label}: ${selected?.label ?? ""}`}
                onClick={() => setOpen((prev) => !prev)}
                className={`flex min-h-11 w-full items-center gap-2 rounded-xl border px-3 py-1.5 text-left transition-all focus:outline-none focus-visible:ring-2 ${triggerClass}`}
            >
                {icon && (
                    <span
                        className={`shrink-0 ${
                            isNavy
                                ? "text-rcf-gold"
                                : activeHighlight
                                    ? "text-rcf-navy"
                                    : "text-slate-400"
                        }`}
                        aria-hidden="true"
                    >
                        {icon}
                    </span>
                )}

                <span className="min-w-0 flex-1">
                    <span
                        className={`block text-[10px] font-bold uppercase tracking-wider leading-none ${
                            isNavy ? "text-white/60" : "text-slate-400"
                        }`}
                    >
                        {label}
                    </span>
                    <span className="mt-1 flex min-w-0 items-center gap-1.5">
                        <span
                            className={`truncate text-xs font-semibold leading-tight ${
                                isNavy ? "text-white" : "text-slate-900"
                            }`}
                        >
                            {selected?.label ?? ""}
                        </span>
                        {selected?.count !== undefined && (
                            <span
                                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums ${
                                    isNavy
                                        ? "bg-rcf-gold text-rcf-navy"
                                        : activeHighlight
                                            ? "bg-rcf-navy/10 text-rcf-navy"
                                            : "bg-slate-100 text-slate-600"
                                }`}
                            >
                                {selected.count}
                            </span>
                        )}
                    </span>
                </span>

                <ChevronDown
                    className={`h-4 w-4 shrink-0 transition-transform duration-150 motion-reduce:transition-none ${
                        open ? "rotate-180" : ""
                    } ${isNavy ? "text-white/70" : "text-slate-400"}`}
                    aria-hidden="true"
                />
            </button>

            {open && (
                <div
                    id={listboxId}
                    role="listbox"
                    aria-labelledby={buttonId}
                    className={`absolute top-full mt-1.5 w-64 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl ${
                        align === "right" ? "right-0" : "left-0"
                    }`}
                >
                    {options.map((option) => {
                        const isSelected = option.value === value;
                        return (
                            <button
                                key={option.value}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                onClick={() => {
                                    onChange(option.value);
                                    setOpen(false);
                                }}
                                className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-rcf-navy ${
                                    isSelected
                                        ? "bg-rcf-navy/5 text-rcf-navy"
                                        : "text-slate-700 hover:bg-slate-50"
                                }`}
                            >
                                <span className="flex min-w-0 items-center gap-2">
                                    <Check
                                        className={`h-3.5 w-3.5 shrink-0 ${
                                            isSelected ? "text-rcf-navy opacity-100" : "opacity-0"
                                        }`}
                                        aria-hidden="true"
                                    />
                                    <span className="min-w-0">
                                        <span
                                            className={`block truncate text-xs ${
                                                isSelected ? "font-bold" : "font-medium"
                                            }`}
                                        >
                                            {option.label}
                                        </span>
                                        {option.subLabel && (
                                            <span
                                                className={`block truncate text-[10px] ${
                                                    isSelected ? "text-rcf-navy/70" : "text-slate-400"
                                                }`}
                                            >
                                                {option.subLabel}
                                            </span>
                                        )}
                                    </span>
                                </span>

                                {option.count !== undefined && (
                                    <span
                                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                                            isSelected
                                                ? "bg-rcf-navy text-white"
                                                : "bg-slate-100 text-slate-600"
                                        }`}
                                    >
                                        {option.count}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
