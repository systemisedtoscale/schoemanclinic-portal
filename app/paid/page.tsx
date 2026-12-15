import type { Metadata } from "next";

export const metadata: Metadata = { title: "Payment · The Schoeman Clinic", robots: { index: false } };

/** Where Stripe's payment page returns to. Shows nothing about the payment: Stripe's receipt is the record. */
export default async function PaidPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const { done } = await searchParams;
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 px-6 py-16">
      <p className="type-eyebrow text-content-muted">The Schoeman Clinic</p>
      <h1 className="type-page-title">{done ? "Thank you" : "Payment not completed"}</h1>
      <p className="type-body text-content-muted">
        {done
          ? "Your payment has been received. Stripe emails your receipt. You can close this page."
          : "No payment was taken. You can use the link in your message again while it is valid, or contact the clinic on +44 (0)20 3006 3224."}
      </p>
    </main>
  );
}
