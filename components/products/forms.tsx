"use client";

import { useActionState } from "react";

import { FormMessage } from "@/components/profile/form-message";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { addProduct, archiveProduct, updateProduct, type ProductFormState } from "@/lib/products/actions";

const initial: ProductFormState = {};

type Values = { productId: string; priceId: string; name: string; description: string | null; amountPence: number };

/** Adds a product, or changes one when `product` is given. Prices are in pounds, one-off. */
export function ProductForm({ product, idPrefix }: { product?: Values; idPrefix: string }) {
  const [state, action, pending] = useActionState(product ? updateProduct : addProduct, initial);
  return (
    <form
      action={action}
      className="flex flex-col gap-4"
      // A fresh key for each product added; the button is disabled while saving, so one press makes one product (S-498).
      onSubmit={(e) => {
        const field = e.currentTarget.elements.namedItem("key");
        if (field instanceof HTMLInputElement) field.value = crypto.randomUUID();
      }}
    >
      {product ? (
        <>
          <input type="hidden" name="productId" value={product.productId} />
          <input type="hidden" name="priceId" value={product.priceId} />
        </>
      ) : (
        <input type="hidden" name="key" defaultValue="" />
      )}
      <div className="grid gap-4 md:grid-cols-[1fr_10rem]">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-name`}>Name</Label>
          <Input id={`${idPrefix}-name`} name="name" required maxLength={200} defaultValue={product?.name ?? ""} placeholder="Follow-up consultation, 30 minutes" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-price`}>Price (£)</Label>
          <Input id={`${idPrefix}-price`} name="price" required inputMode="decimal" defaultValue={product ? (product.amountPence / 100).toFixed(2) : ""} placeholder="180.00" />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-description`}>Description (optional)</Label>
        <Textarea id={`${idPrefix}-description`} name="description" maxLength={500} defaultValue={product?.description ?? ""} className="min-h-16" />
      </div>
      <FormMessage state={state} />
      <div>
        <Button type="submit" variant={product ? "outline" : "primary"} loading={pending}>
          {product ? "Save" : "Add product"}
        </Button>
      </div>
    </form>
  );
}

export function ArchiveProductButton({ productId, name }: { productId: string; name: string }) {
  const [state, action, pending] = useActionState(archiveProduct, initial);
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="productId" value={productId} />
      <ConfirmButton size="sm" variant="destructive" loading={pending} confirmTitle={`Archive ${name}?`} confirmText="It leaves the Billing tab, so nobody can be asked to pay for it. Payment links already sent still work, and past payments stay in Stripe." confirmLabel="Archive">
        Archive<span className="sr-only"> {name}</span>
      </ConfirmButton>
      <FormMessage state={state} />
    </form>
  );
}
