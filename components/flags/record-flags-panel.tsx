import { FlagList } from "@/components/flags/flag-list";
import type { RecordFlag } from "@/lib/data/flags";

/**
 * What Clinic Hub spotted on this patient's record: open flags, new ones counted. Shown with the results and
 * again at the top of the notes, so a doctor writing a note sees the red flags beside it.
 */
export function RecordFlagsPanel({ flags, canMark }: { flags: RecordFlag[]; canMark: boolean }) {
  if (flags.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 rounded-card border border-surface-border bg-surface-raised p-4">
      <h3 className="type-card-title">Spotted by Clinic Hub</h3>
      <p className="type-small text-content-muted">
        {flags.filter((f) => f.status === "new").length} new of {flags.length} open.
      </p>
      <FlagList flags={flags} canMark={canMark} />
    </div>
  );
}
