import { Check, Clock, PencilLine, X } from "lucide-react";

import { StatusPill } from "@/components/ui/status-pill";

const STATUS = {
  draft: { tone: "neutral", label: "Draft", icon: PencilLine },
  waiting: { tone: "warning", label: "Waiting for approval", icon: Clock },
  approved: { tone: "success", label: "Approved", icon: Check },
  declined: { tone: "danger", label: "Declined", icon: X },
} as const;

export function VersionStatus({ status }: { status: string }) {
  return status in STATUS ? <StatusPill {...STATUS[status as keyof typeof STATUS]} /> : null;
}
