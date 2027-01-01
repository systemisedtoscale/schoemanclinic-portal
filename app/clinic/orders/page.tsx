import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { CancelOrderButton, CloseByHandForm, FollowUpForm, RefundOrderButton, SampleTakenButton, SendToTdlButton } from "@/components/orders/forms";
import { PartRefundForm } from "@/components/payments/part-refund-form";
import { OrdersTable } from "@/components/orders/parts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { getCurrentUser } from "@/lib/auth/session";
import { listClinicOrders, listOrderFollowUps, listTdlMessages, type OrderSummary } from "@/lib/data/orders";
import { isStripeConfigured } from "@/lib/env";
import { formatDate, formatMoney } from "@/lib/format";
import { areTdlOrdersLive } from "@/lib/labs/tdl-orders";
import { GUTMAP_ORDER_URL, OPEN_STATUSES, TDL_PROBLEMS } from "@/lib/orders/constants";

export const metadata: Metadata = { title: "Lab orders · Clinic Hub" };

/** Blood test orders: those waiting for payment or a sample, and those finished. */
export default async function ClinicOrdersPage({ searchParams }: { searchParams: Promise<{ ordered?: string; refunded?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.isSuspended || !user.roles.some((r) => r === "doctor" || r === "pa" || r === "admin")) redirect("/clinic");
  const { ordered, refunded } = await searchParams;
  const [orders, followUps] = await Promise.all([listClinicOrders(), listOrderFollowUps()]);
  const canAct = user.roles.some((r) => r === "doctor" || r === "pa");
  const isAdmin = user.roles.includes("admin");
  const open = orders.filter((o) => OPEN_STATUSES.includes(o.status));
  const finished = orders.filter((o) => !OPEN_STATUSES.includes(o.status));
  const done = finished.slice(0, 50);
  const tdl = await listTdlMessages([...open, ...done].filter((o) => o.paidAt).map((o) => o.id));
  const live = areTdlOrdersLive();
  /** Where a paid order stands with TDL, and its request form. */
  const lab = (o: OrderSummary) => {
    const message = tdl.get(o.id);
    const label = `${o.panelName} for ${o.patientName}`;
    const waiting = o.status === "paid" || o.status === "sample_taken";
    return (
      <>
        {message?.status === "sent" ? (
          <span className="type-small text-content-muted">
            {o.refundedAt ? `Sent to TDL ${formatDate(message.at)}, before the refund. Please tell TDL it is cancelled.` : `Sent to TDL ${formatDate(message.at)}`}
          </span>
        ) : null}
        {message?.status === "failed" && message.reason ? <span className="type-small text-status-danger">Not confirmed by TDL. {TDL_PROBLEMS[message.reason]}</span> : null}
        {message?.status === "sending" ? <span className="type-small text-content-muted">Being sent to TDL</span> : null}
        {live && waiting && o.toTdl ? (
          <a href={`/clinic/orders/${o.id}/form`} target="_blank" rel="noopener noreferrer" className="type-small text-content underline underline-offset-4">
            Request form<span className="sr-only"> for {label} (opens in a new tab)</span>
          </a>
        ) : null}
        {live && canAct && waiting && o.toTdl && message?.status !== "sent" ? <SendToTdlButton orderId={o.id} label={label} again={Boolean(message)} /> : null}
      </>
    );
  };
  const partRefund = (o: OrderSummary) =>
    isAdmin && o.paidAt && !o.refundedAt ? <PartRefundForm target="order" id={o.id} left={formatMoney(o.pricePence - o.partRefundedPence)} label={`${o.panelName} for ${o.patientName}`} /> : null;

  return (
    <>
      <PageHeader
        eyebrow="Clinical"
        title="Lab "
        accent="orders"
        description="Order from a patient's record. The patient pays, then gets their barcode and how to prepare. Record the sample once it is taken; results arrive by the lab or by PDF import."
      >
        <div className="flex flex-wrap items-center gap-6">
          <a href={GUTMAP_ORDER_URL} target="_blank" rel="noopener noreferrer" className="type-button-label text-content no-underline">
            Order GutMap<span className="sr-only"> (opens their site in a new tab)</span>
          </a>
          {isAdmin ? (
            <Link href="/clinic/panels" className="type-button-label text-content no-underline">
              Panels and fees
            </Link>
          ) : null}
        </div>
      </PageHeader>

      {ordered ? (
        <div className="mb-6">
          <Alert variant={ordered === "told" ? "success" : "warning"}>
            <AlertDescription>
              {ordered === "told" ? "Order made, and the patient has been told." : "Order made. The patient could not be told by email or WhatsApp, so please let them know."}
            </AlertDescription>
          </Alert>
        </div>
      ) : null}
      {refunded && isAdmin ? (
        <div className="mb-6">
          <Alert variant={refunded === "told" ? "success" : "warning"}>
            <AlertDescription>
              {refunded === "told"
                ? "Refunded, and the patient has been told."
                : refunded === "already"
                  ? "That order was already refunded."
                  : "Refunded. The patient could not be told by email or WhatsApp, so please let them know."}
            </AlertDescription>
          </Alert>
        </div>
      ) : null}
      {!isStripeConfigured() ? (
        <div className="mb-6">
          <Alert variant="warning">
            <AlertDescription>Online payment is not switched on, so patients cannot pay yet and no barcode is made.</AlertDescription>
          </Alert>
        </div>
      ) : null}

      {followUps.length > 0 ? (
        <section aria-labelledby="follow" className="mb-12 flex flex-col gap-4">
          <SectionHeader id="follow" title="Closed unpaid, to " accent="follow up">
            <span className="type-small text-content-muted">Check the patient is still interested and whether they have booked</span>
          </SectionHeader>
          <ul className="flex flex-col divide-y divide-surface-border border border-surface-border bg-surface-raised">
            {followUps.map((f) => (
              <li key={f.orderId} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                <span>
                  <Link href={`/clinic/patients/${f.patientId}`} className="text-content underline underline-offset-4">
                    {f.patientName}
                  </Link>
                  <span className="type-small block text-content-muted">
                    {f.orderRef}, closed {formatDate(f.lapsedAt)}. {f.nextAppointment ? `Next appointment ${formatDate(f.nextAppointment)}.` : "No appointment booked."}
                  </span>
                </span>
                <FollowUpForm orderId={f.orderId} label={`${f.orderRef} for ${f.patientName}`} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="open" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="open" title="In " accent="progress" />
        {open.length === 0 ? (
          <EmptyState>No orders in progress.</EmptyState>
        ) : (
          <OrdersTable
            rows={open}
            showPatient
            actions={(o) => {
              const sample = canAct && o.status === "paid";
              const cancel = canAct && o.status === "sent_to_patient";
              const refund = isAdmin && (o.status === "paid" || o.status === "sample_taken");
              const close = isAdmin && o.status === "sent_to_patient";
              if (!sample && !cancel && !refund && !close && !o.paidAt) return <span className="type-small text-content-muted">None</span>;
              return (
                <div className="flex flex-wrap items-start gap-2">
                  {sample ? <SampleTakenButton orderId={o.id} label={`${o.panelName} for ${o.patientName}`} /> : null}
                  {cancel ? <CancelOrderButton orderId={o.id} label={`${o.panelName} for ${o.patientName}`} /> : null}
                  {refund ? <RefundOrderButton orderId={o.id} amount={formatMoney(o.pricePence - o.partRefundedPence)} label={`${o.panelName} for ${o.patientName}`} /> : null}
                  {partRefund(o)}
                  {o.paidAt ? lab(o) : null}
                  {close ? <CloseByHandForm orderId={o.id} label={`${o.panelName} for ${o.patientName}`} /> : null}
                </div>
              );
            }}
          />
        )}
      </section>

      <section aria-labelledby="done" className="flex flex-col gap-4">
        <SectionHeader id="done" title="Recently " accent="finished" />
        {done.length === 0 ? <EmptyState>None yet.</EmptyState> : <OrdersTable rows={done} showPatient actions={(o) => (
              <div className="flex flex-wrap items-start gap-2">
                {partRefund(o)}
                {o.paidAt ? lab(o) : null}
              </div>
            )} />}
        {finished.length > done.length ? <p className="type-small text-content-muted">Showing the 50 most recent. Older orders are kept on each patient&apos;s record.</p> : null}
      </section>
    </>
  );
}
