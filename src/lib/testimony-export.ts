import { downloadCsv, fileSlug } from "@/lib/csv";
import { formatEventDateTime, parseEventDate } from "@/lib/event-utils";
import { categoryLabel, type Testimony } from "@/lib/testimonies";
import type { CycleRange } from "@/lib/testimony-cycle";

export type TestimonyExportFormat = "copy" | "txt" | "csv";

function cycleHeaderLabel(cycleInfo?: CycleRange): string {
    if (!cycleInfo) return "Sunday Service";
    return cycleInfo.id !== "all" && cycleInfo.id !== "older"
        ? `${cycleInfo.label} (${cycleInfo.sundayLabel})`
        : cycleInfo.label;
}

export function formatTestimoniesScript(
    list: Testimony[],
    cycleInfo?: CycleRange,
    markdown = false,
): string {
    const title = cycleHeaderLabel(cycleInfo);
    const heading = markdown
        ? `*RCF FUTA TESTIMONIES — ${title}*\n\n`
        : `RCF FUTA TESTIMONIES — ${title}\n${"=".repeat(40)}\n\n`;

    const body = list
        .map((t, idx) => {
            const author = t.isAnonymous ? "Anonymous" : t.authorName;
            const cat = categoryLabel(t.category);
            const scripture = t.scriptureReference ? ` (${t.scriptureReference})` : "";
            if (markdown) {
                return `*${idx + 1}. ${t.title}*${scripture}\n_By: ${author} · ${cat}_\n\n${t.body}\n`;
            }
            return `${idx + 1}. ${t.title}${scripture}\nBy: ${author} · ${cat}\n\n${t.body}\n`;
        })
        .join("\n--------------------\n\n");

    return heading + body;
}

export async function exportTestimoniesFile(
    mode: TestimonyExportFormat,
    list: Testimony[],
    cycleInfo?: CycleRange,
    includeStatus = false,
): Promise<void> {
    const dateStamp = new Date().toISOString().slice(0, 10);
    const baseName = `testimonies-${fileSlug(cycleInfo?.label ?? "sunday")}-${dateStamp}`;

    if (mode === "copy") {
        await navigator.clipboard.writeText(formatTestimoniesScript(list, cycleInfo, true));
        return;
    }

    if (mode === "txt") {
        const blob = new Blob(["\uFEFF" + formatTestimoniesScript(list, cycleInfo, false)], {
            type: "text/plain;charset=utf-8",
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${baseName}.txt`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        return;
    }

    const headers = [
        "#",
        "Title",
        "Category",
        "Scripture",
        "Author",
        "Guest",
        ...(includeStatus ? ["Status"] : []),
        "Date",
        "Testimony",
    ];
    const rows = list.map((t, idx) => [
        idx + 1,
        t.title,
        categoryLabel(t.category),
        t.scriptureReference ?? "",
        t.isAnonymous ? "Anonymous" : t.authorName,
        t.isGuest ? "Yes" : "No",
        ...(includeStatus ? [t.status] : []),
        formatEventDateTime(parseEventDate(t.createdAt)),
        t.body,
    ]);
    downloadCsv(`${baseName}.csv`, headers, rows);
}
