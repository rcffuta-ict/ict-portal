import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { canManageEvents } from "@/lib/event-access";
import { listEventAdminCandidatesAction, listEventUnitsAction } from "../actions";
import { EventEditorForm } from "@/components/events/EventEditorForm";
import type { Metadata } from "next";

export const metadata: Metadata = {
    title: "Create Event",
    description: "Create a new RCF FUTA event and customize its registration form.",
};

export const dynamic = "force-dynamic";

export default async function NewEventPage() {
    const canManage = await canManageEvents();
    if (!canManage) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
                <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-8 text-center">
                    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50">
                        <ShieldAlert className="h-7 w-7 text-amber-600" />
                    </div>
                    <h1 className="mt-4 text-xl font-bold text-slate-900">Restricted area</h1>
                    <p className="mt-2 text-sm text-slate-500">
                        Only the System Admin can create new events.
                    </p>
                    <Link
                        href="/events"
                        className="mt-6 inline-flex rounded-2xl bg-rcf-navy px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-rcf-navy-light"
                    >
                        Back to events
                    </Link>
                </div>
            </div>
        );
    }

    const [units, adminCandidates] = await Promise.all([
        listEventUnitsAction(),
        listEventAdminCandidatesAction(),
    ]);

    return (
        <EventEditorForm
            mode="create"
            canManage
            units={units}
            adminCandidates={adminCandidates}
        />
    );
}
