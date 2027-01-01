import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getCurrentUser } from "@/lib/auth/session";
import { listUnpaidCharges } from "@/lib/data/charges";
import { listClinicOrders } from "@/lib/data/orders";
import { listRepeatRequests } from "@/lib/data/prescriptions";
import { getResultsQueue } from "@/lib/data/results";
import { listOpenSupplyOrders, type OpenSupplyOrder } from "@/lib/data/supply-orders";
import { todayInLondon } from "@/lib/calendar/time";
import { isGhlConfigured } from "@/lib/env";
import { formatDate, formatMoney } from "@/lib/format";
import { openTasks, unpaidInvoices, type GhlInvoice, type GhlTask } from "@/lib/ghl/client";
import { SUPPLY_STATUS_LABELS } from "@/lib/supply-orders/constants";
import { pendingClient } from "@/lib/supabase/pending";

export const metadata: Metadata = { title: "Admin overview · The Schoeman Clinic" };

type Outside<T> = { rows: T[]; note: string | null };

/** A GoHighLevel list, or a plain note saying why it is not shown; never an error page. */
async function fromGhl<T>(read: () => Promise<T[]>): Promise<Outside<T>> {
  if (!isGhlConfigured()) return { rows: [], note: "GoHighLevel is not connected yet." };
  try {
    return { rows: await read(), note: null };
  } catch {
    return { rows: [], note: "GoHighLevel did not return this list. Its token may need read access to tasks and invoices." };
  }
}

function SupplierGroups({ orders }: { orders: OpenSupplyOrder[] }) {
  const suppliers = [...new Set(orders.map((o) => o.supplier))].sort();
  return (
    <div className="flex flex-col gap-5">
      {suppliers.map((supplier) => (
        <div key={supplier} className="flex flex-col gap-2">
          <h3 className="type-card-title">
            {supplier} <span className="type-small text-content-muted">({orders.filter((o) => o.supplier === supplier).length})</span>
          </h3>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Patient</TableHead>
                <TableHead>What</TableHead>
                <TableHead>Sent</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders
                .filter((o) => o.supplier === supplier)
                .map((o) => (
                  <TableRow key={o.id}>
                    <TableCell>
                      <Link href={`/clinic/patients/${o.patientId}#orders-sent`}>{o.patientName}</Link>
                    </TableCell>
                    <TableCell>{o.items}</TableCell>
                    <TableCell className="tabular-nums">{formatDate(o.sentOn)}</TableCell>
                    <TableCell>{SUPPLY_STATUS_LABELS[o.status]}</TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </div>
      ))}
    </div>
  );
}

/**
 * One view across every patient for the office: open tasks with owner and due date, money still
 * owed, prescriptions and supplements by where they went, and results waiting for a doctor
 * (Dr Schoeman's review, 9 December 2026). Admins and PAs.
 */
export default async function AdminOverviewPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.roles.some((r) => r === "admin" || r === "pa")) redirect("/clinic");
  // This page lists GoHighLevel tasks and invoices for every patient, so each view is logged first.
  const logged = await (await pendingClient()).rpc("log_admin_overview_view");
  if (logged.error) throw new Error("Could not write to the activity log.");

  const [tasks, invoices, labOrders, requests, supply, results, charges] = await Promise.all([
    fromGhl<GhlTask>(openTasks),
    fromGhl<GhlInvoice>(unpaidInvoices),
    listClinicOrders(),
    listRepeatRequests(),
    listOpenSupplyOrders(),
    getResultsQueue(),
    listUnpaidCharges(),
  ]);
  const unpaidBloods = labOrders.filter((o) => o.status === "sent_to_patient");
  const unpaidRepeats = requests.filter((r) => r.stage === "unpaid");
  const prescriptions = supply.filter((o) => o.kind === "prescription");
  const supplements = supply.filter((o) => o.kind === "supplement");
  const today = todayInLondon();
  const overdueTasks = tasks.rows.filter((t) => t.dueDate && t.dueDate.slice(0, 10) < today).length;

  return (
    <>
      <PageHeader eyebrow="Admin" title="The office " accent="at a glance" description="Everything waiting across all patients: tasks, money owed, prescriptions and supplements on their way, and results waiting for a doctor." />

      <div className="mb-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Open tasks" value={tasks.note ? "Not shown" : String(tasks.rows.length)} context={overdueTasks ? `${overdueTasks} overdue` : undefined} urgent={overdueTasks > 0} href="#tasks" />
        <StatCard label="Unpaid" value={String(invoices.rows.length + charges.length + unpaidBloods.length + unpaidRepeats.length)} href="#unpaid" />
        <StatCard label="Orders on their way" value={String(supply.length)} href="#prescriptions-sent" />
        <StatCard label="Results for sign-off" value={String(results.awaiting.length)} href="#signoff" />
      </div>

      <section aria-labelledby="tasks" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="tasks" title="Open " accent="tasks" />
        {tasks.note ? (
          <p className="type-small text-content-muted">{tasks.note}</p>
        ) : tasks.rows.length === 0 ? (
          <EmptyState>No open tasks in GoHighLevel.</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Task</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead>Due</TableHead>
                <TableHead>Contact</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...tasks.rows]
                .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"))
                .map((t) => (
                  <TableRow key={t.id}>
                    <TableCell>{t.title}</TableCell>
                    <TableCell>{t.owner ?? "Nobody yet"}</TableCell>
                    <TableCell className="tabular-nums">
                      {t.dueDate ? formatDate(t.dueDate) : "No date"}
                      {t.dueDate && t.dueDate.slice(0, 10) < today ? " · overdue" : ""}
                    </TableCell>
                    <TableCell>{t.contact ?? "None"}</TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        )}
      </section>

      <section aria-labelledby="unpaid" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="unpaid" title="Money " accent="owed" />
        <div className="flex flex-col gap-2">
          <h3 className="type-card-title">GoHighLevel invoices</h3>
          {invoices.note ? (
            <p className="type-small text-content-muted">{invoices.note}</p>
          ) : invoices.rows.length === 0 ? (
            <EmptyState>No invoices outstanding.</EmptyState>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Invoice</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead>Owed</TableHead>
                  <TableHead>Due</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoices.rows.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell>
                      {i.name}
                      {i.number ? <span className="type-small text-content-muted"> · {i.number}</span> : null}
                    </TableCell>
                    <TableCell>{i.contact ?? ""}</TableCell>
                    <TableCell className="tabular-nums">
                      {i.currency === "GBP" ? formatMoney(Math.round(i.amountDue * 100)) : `${i.amountDue.toFixed(2)} ${i.currency}`}
                    </TableCell>
                    <TableCell className="tabular-nums">{i.dueDate ? formatDate(i.dueDate) : ""}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="flex flex-col gap-2">
            <h3 className="type-card-title">Payment links not paid ({charges.length})</h3>
            {charges.length === 0 ? (
              <EmptyState>None waiting.</EmptyState>
            ) : (
              <ul className="flex flex-col divide-y divide-surface-border border border-surface-border">
                {charges.map((c) => (
                  <li key={c.id} className="px-4 py-2">
                    <Link href={`/clinic/patients/${c.patientId}`}>{c.patientName}</Link>
                    <span className="type-small text-content-muted">
                      {" "}
                      · {c.description} · {formatMoney(c.amountPence)} · sent {formatDate(c.askedAt)}{c.expired ? " · link expired, send a new one" : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="type-card-title">Blood tests not paid ({unpaidBloods.length})</h3>
            {unpaidBloods.length === 0 ? (
              <EmptyState>None waiting.</EmptyState>
            ) : (
              <ul className="flex flex-col divide-y divide-surface-border border border-surface-border">
                {unpaidBloods.map((o) => (
                  <li key={o.id} className="px-4 py-2">
                    <Link href={`/clinic/patients/${o.patientId}#bloods`}>{o.patientName}</Link>
                    <span className="type-small text-content-muted">
                      {" "}
                      · {o.panelName} · {formatMoney(o.pricePence)} · ordered {formatDate(o.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="type-card-title">Repeat fees not paid ({unpaidRepeats.length})</h3>
            {unpaidRepeats.length === 0 ? (
              <EmptyState>None waiting.</EmptyState>
            ) : (
              <ul className="flex flex-col divide-y divide-surface-border border border-surface-border">
                {unpaidRepeats.map((r) => (
                  <li key={r.id} className="px-4 py-2">
                    <Link href={`/clinic/prescriptions/${r.id}`}>{r.patientName}</Link>
                    <span className="type-small text-content-muted"> · asked {formatDate(r.requestedAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby="prescriptions-sent" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="prescriptions-sent" title="Prescriptions " accent="on their way" />
        {prescriptions.length === 0 ? <EmptyState>Nothing waiting to be delivered.</EmptyState> : <SupplierGroups orders={prescriptions} />}
      </section>

      <section aria-labelledby="supplements-sent" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="supplements-sent" title="Supplement orders " accent="on their way" />
        {supplements.length === 0 ? <EmptyState>Nothing waiting to be delivered.</EmptyState> : <SupplierGroups orders={supplements} />}
      </section>

      <section aria-labelledby="signoff" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="signoff" title="Results waiting for " accent="a doctor">
          <Link href="/clinic/results" className="type-button-label text-content no-underline">
            Open results
          </Link>
        </SectionHeader>
        {results.awaiting.length === 0 ? (
          <EmptyState>No results waiting for sign-off.</EmptyState>
        ) : (
          <ul className="flex flex-col divide-y divide-surface-border border border-surface-border">
            {results.awaiting.map((r) => (
              <li key={r.id} className="px-4 py-2">
                <Link href={`/clinic/results/${r.id}`}>{r.patientName}</Link>
                <span className="type-small text-content-muted">
                  {" "}
                  · {r.labName ?? "Lab results"} · received {formatDate(r.receivedAt)}
                  {r.outOfRangeCount ? ` · ${r.outOfRangeCount} out of range` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
