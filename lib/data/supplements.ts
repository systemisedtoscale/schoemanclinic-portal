import "server-only";

import { pendingClient } from "@/lib/supabase/pending";

/** The clinic's supplement list, read through the signed-in person's session: the whole team may read it. */

export type Supplement = {
  id: string;
  name: string;
  brand: string | null;
  purpose: string | null;
  supplier: string;
  link: string;
  discountCode: string | null;
  staffNote: string | null;
  archived: boolean;
};

const COLUMNS = "id, name, brand, purpose, supplier, link, discount_code, staff_note, archived_at";

type Row = {
  id: string;
  name: string;
  brand: string | null;
  purpose: string | null;
  supplier: string;
  link: string;
  discount_code: string | null;
  staff_note: string | null;
  archived_at: string | null;
};

const toSupplement = (r: Row): Supplement => ({
  id: r.id,
  name: r.name,
  brand: r.brand,
  purpose: r.purpose,
  supplier: r.supplier,
  link: r.link,
  discountCode: r.discount_code,
  staffNote: r.staff_note,
  archived: r.archived_at !== null,
});

/** The current list, or the archived products, by what they are for and then by name. */
export async function listSupplements({ archived = false }: { archived?: boolean } = {}): Promise<Supplement[]> {
  const supabase = await pendingClient();
  const query = supabase.from("supplements").select(COLUMNS).order("purpose", { nullsFirst: false }).order("name");
  const { data, error } = await (archived ? query.not("archived_at", "is", null) : query.is("archived_at", null));
  if (error) throw new Error("Could not load the supplement list.");
  return data.map(toSupplement);
}

export async function getSupplement(id: string): Promise<Supplement | null> {
  const supabase = await pendingClient();
  const { data, error } = await supabase.from("supplements").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error("Could not load the supplement.");
  return data ? toSupplement(data) : null;
}
