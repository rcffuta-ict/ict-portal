import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { getEventForEditAction } from "../../actions";
import { EventEditorForm } from "@/components/events/EventEditorForm";
import type { EventRecord } from "@/lib/event-utils";
import type { Metadata } from "next";

export const metadata: Metadata = {
    title: "Edit Event",
    description: "Edit event details and registration form.",
};

export const dynamic = "force-dynamic";

export default async function EditEventPage({
    params,
}: {
    params: Promise<{ slug: string }>;
}) {
    const { slug } = await params;
    const res = await getEventForEditAction(slug);

    if (!res.success || !res.event) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
                <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-8 text-center">
                    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50">
                        <ShieldAlert className="h-7 w-7 text-amber-600" />
                    </div>
                    <h1 className="mt-4 text-xl font-bold text-slate-900">Edit unavailable</h1>
                    <p className="mt-2 text-sm text-slate-500">
                        {res.error || "You don't have permission to edit this event."}
                    </p>
                    <Link
                        href={`/events/${slug}`}
                        className="mt-6 inline-flex rounded-2xl bg-rcf-navy px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-rcf-navy-light"
                    >
                        Back to event
                    </Link>
                </div>
            </div>
        );
    }

    return (
        <EventEditorForm
            mode="edit"
            event={res.event as EventRecord}
            canManage={res.access.manage}
            units={res.units}
            adminCandidates={res.adminCandidates}
            initialAdminIds={res.adminProfileIds}
        />
    );
}
