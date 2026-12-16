import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ArchiveProductButton, ProductForm } from "@/components/products/forms";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { getCurrentUser } from "@/lib/auth/session";
import { isStripeConfigured } from "@/lib/env";
import { formatMoney } from "@/lib/format";
import { listStripeProducts, type StripeProduct } from "@/lib/stripe/products";

export const metadata: Metadata = { title: "Products · The Schoeman Clinic" };

/**
 * The clinic's products and prices, kept in its Stripe account and managed here: add, rename, reprice
 * and archive. What is listed here is what the Billing tab offers on a patient's record.
 */
export default async function ProductsPage() {
  const user = await getCurrentUser();
  if (!user || user.isSuspended || !user.roles.some((r) => r === "doctor" || r === "pa" || r === "admin")) redirect("/clinic");
  const connected = isStripeConfigured();
  let products: StripeProduct[] | null = null;
  if (connected) products = await listStripeProducts().catch(() => null);

  return (
    <>
      <PageHeader
        eyebrow="Clinic"
        title="Products and "
        accent="prices"
        description="Consultations, programmes and anything else the clinic charges for. They are kept in the clinic's Stripe account and offered in the Billing tab on every patient's record. Keep names free of treatment detail: patients see them on Stripe's payment page and receipt."
      />

      <section aria-labelledby="product-list" className="mb-12 flex flex-col gap-4">
        <SectionHeader id="product-list" title="In the " accent="catalogue" />
        {!connected ? (
          <EmptyState>Stripe is not connected.</EmptyState>
        ) : products === null ? (
          <EmptyState>The products could not be read from Stripe. Check the clinic&apos;s Stripe key can read Products and Prices.</EmptyState>
        ) : products.length === 0 ? (
          <EmptyState>No products yet. Add the first one below.</EmptyState>
        ) : (
          <ul className="flex flex-col divide-y divide-surface-border border-y border-surface-border">
            {products.map((p) => (
              <li key={p.priceId} className="flex flex-col gap-2 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-content">{p.name}</span>
                  <span className="tabular-nums">{formatMoney(p.amountPence)}</span>
                </div>
                {p.description ? <p className="type-small text-content-muted">{p.description}</p> : null}
                <details>
                  <summary className="type-small cursor-pointer text-content-muted">
                    Change<span className="sr-only"> {p.name}</span>
                  </summary>
                  <div className="flex flex-col gap-4 pt-3">
                    <ProductForm product={p} idPrefix={`p-${p.productId}`} />
                    <ArchiveProductButton productId={p.productId} name={p.name} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>

      {connected ? (
        <Card className="mb-12">
          <CardHeader>
            <CardTitle>Add a product</CardTitle>
          </CardHeader>
          <CardContent>
            <ProductForm idPrefix="new-product" />
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
