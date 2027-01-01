"use client";

import * as React from "react";
import {
  Activity,
  Briefcase,
  CalendarDays,
  CalendarRange,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Contact,
  FileText,
  Flag,
  FlaskConical,
  Gauge,
  GraduationCap,
  Home,
  KanbanSquare,
  LayoutGrid,
  Leaf,
  Library,
  LineChart,
  ListChecks,
  ListOrdered,
  ListTodo,
  Mail,
  Microscope,
  MessageSquare,
  MessageSquareHeart,
  MessagesSquare,
  Pill,
  Receipt,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
  Watch,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AppRole } from "@/lib/invitations/constants";
import { cn } from "@/lib/utils";

import { ComingSoon } from "./coming-soon";
import { refreshMessageCount, useLiveMessageCount } from "./live-message-count";
import { useSidebar } from "./sidebar-state";

type NavItem = {
  label: string;
  icon: LucideIcon;
  /** Set only for screens that exist. The rest show as disabled with "Coming soon". */
  href?: string;
  /** The counts shown on the item, added together. */
  countKeys?: readonly ("review" | "imports" | "messages" | "patientMessages" | "questions" | "flags" | "library")[];
  /** Other pages on which the item shows as current (a page it links to from its own). */
  alsoCurrent?: readonly string[];
  /** Shown only to people who hold one of these roles. Everyone sees an item with none set. */
  roles?: readonly AppRole[];
};

type NavGroup = { eyebrow?: string; items: NavItem[] };

export type PortalKind = "patient" | "clinic";
export type NavCounts = { review: number; imports: number; messages?: number; patientMessages?: number; questions?: number; flags?: number; library?: number };

const NAV: Record<PortalKind, NavGroup[]> = {
  patient: [
    { items: [{ label: "Home", icon: Home, href: "/portal" }] },
    {
      eyebrow: "My health",
      items: [
        { label: "My results", icon: Activity, href: "/portal/results" },
        { label: "Lab orders", icon: FlaskConical, href: "/portal/bloods" },
        { label: "Upload results", icon: Upload },
        { label: "Wearables", icon: Watch, href: "/portal/wearables" },
        { label: "Education", icon: GraduationCap, href: "/portal/education" },
      ],
    },
    {
      eyebrow: "Care",
      items: [
        { label: "Appointments", icon: CalendarDays, href: "/portal/appointments" },
        { label: "Prescriptions", icon: Pill, href: "/portal/prescriptions" },
        { label: "Ask the clinic", icon: MessageSquare, href: "/portal/questions" },
      ],
    },
    {
      eyebrow: "Documents",
      items: [
        { label: "Forms", icon: ClipboardCheck, href: "/portal/forms" },
        { label: "Letters and documents", icon: FileText, href: "/portal/documents" },
        { label: "Privacy and consent", icon: Shield, href: "/portal/privacy" },
      ],
    },
  ],
  clinic: [
    {
      items: [
        { label: "Dashboard", icon: LayoutGrid, href: "/clinic" },
        { label: "Diary", icon: CalendarRange, href: "/clinic/diary" },
        { label: "Patients", icon: Users, href: "/clinic/patients" },
      ],
    },
    {
      // Results, the follow-up they lead to, and lab orders, together (Dr Schoeman, 9 December 2026).
      eyebrow: "Labs",
      items: [
        // The import queue is a section of the results page; its count joins the reports to review.
        { label: "Results", icon: ClipboardList, href: "/clinic/results", countKeys: ["review", "imports"] },
        { label: "Follow-up", icon: ListTodo, href: "/clinic/follow-up" },
        { label: "Lab orders", icon: FlaskConical, href: "/clinic/orders", roles: ["doctor", "pa", "admin"] },
        { label: "Specialist tests", icon: Microscope, href: "/clinic/specialist-tests", roles: ["doctor", "nurse", "health_coach", "pa", "admin"] },
      ],
    },
    {
      eyebrow: "Inbox",
      items: [
        // One inbox for GoHighLevel messages and portal questions (Dr Schoeman, 9 December 2026).
        { label: "Patient inbox", icon: Mail, href: "/clinic/patient-messages", countKeys: ["patientMessages", "questions"], alsoCurrent: ["/clinic/questions"] },
        { label: "Team messages", icon: MessagesSquare, href: "/clinic/messages", countKeys: ["messages"] },
      ],
    },
    {
      eyebrow: "Clinical",
      items: [
        { label: "Flags", icon: Flag, href: "/clinic/flags", countKeys: ["flags"], roles: ["doctor", "nurse", "health_coach"] },
        { label: "Letters", icon: FileText, href: "/clinic/letters" },
        { label: "Contacts", icon: Contact, href: "/clinic/contacts", roles: ["doctor", "nurse", "pa", "admin"] },
        { label: "Ask", icon: Sparkles, href: "/clinic/ask", roles: ["doctor", "nurse", "health_coach"] },
        { label: "Library", icon: Library, href: "/clinic/library", countKeys: ["library"] },
        { label: "Research", icon: LineChart, href: "/clinic/research", roles: ["doctor", "admin"] },
        { label: "Prescriptions", icon: Pill, href: "/clinic/prescriptions", roles: ["doctor", "pa", "admin"] },
        { label: "Supplements", icon: Leaf, href: "/clinic/supplements" },
        { label: "Safeguarding", icon: Shield, href: "/clinic/safeguarding", roles: ["doctor", "nurse", "health_coach", "pa", "admin"] },
        { label: "Feedback", icon: MessageSquareHeart, href: "/clinic/feedback", roles: ["doctor", "pa", "admin"] },
      ],
    },
    {
      eyebrow: "Admin",
      items: [
        { label: "Admin overview", icon: Gauge, href: "/clinic/overview", roles: ["pa", "admin"] },
        { label: "Admin pipeline", icon: KanbanSquare, href: "/clinic/pipeline", roles: ["pa", "admin"] },
        { label: "Admin lists", icon: ListOrdered, href: "/clinic/admin-lists", roles: ["pa", "admin", "doctor"] },
        { label: "Team and settings", icon: Settings, href: "/clinic/team", roles: ["pa", "admin", "doctor"] },
        { label: "Booking settings", icon: Clock, href: "/clinic/booking", alsoCurrent: ["/clinic/calendar", "/clinic/late-fees"] },
        { label: "Products and prices", icon: Receipt, href: "/clinic/products", roles: ["doctor", "pa", "admin"] },
        { label: "Panels and fees", icon: ListChecks, href: "/clinic/panels", roles: ["admin"] },
        { label: "Results sign-offs", icon: ShieldCheck, href: "/clinic/signoffs", roles: ["admin"] },
        { label: "Education", icon: GraduationCap, href: "/clinic/education" },
        { label: "Activity", icon: Activity, href: "/clinic/activity", roles: ["admin"] },
        { label: "BrightHR", icon: Briefcase, href: "/clinic/hr" },
      ],
    },
  ],
};

function countOf(item: NavItem, counts: NavCounts | undefined): number {
  return (item.countKeys ?? []).reduce((sum, key) => sum + (counts?.[key] ?? 0), 0);
}

/** The item is the page shown, or a page under it, or one of the pages it also stands for. */
function isCurrent(item: NavItem, pathname: string): boolean {
  if (!item.href) return false;
  const under = (href: string) => href === pathname || (href !== "/clinic" && href !== "/portal" && pathname.startsWith(`${href}/`));
  return under(item.href) || (item.alsoCurrent ?? []).some(under);
}

const rowClass =
  "type-table flex h-nav-row items-center gap-3 rounded-control border-l-2 border-transparent px-3 text-content-inverse-muted no-underline";

/**
 * The navigation. `collapsed` shows icons only, each named in a tooltip with its count as a dot;
 * `foldable` makes each section (Inbox, Clinical and so on) a heading that opens and closes it: closed
 * to start with, except the section holding the current page, and remembered once opened or closed.
 */
function NavRows({
  kind,
  counts,
  roles,
  collapsed = false,
  foldable = false,
}: {
  kind: PortalKind;
  counts?: NavCounts;
  roles: readonly AppRole[];
  collapsed?: boolean;
  foldable?: boolean;
}) {
  const actualPath = usePathname();
  // The item pressed shows as current at once, before its page has arrived.
  const [pressed, setPressed] = React.useState<{ href: string; from: string } | null>(null);
  // Cleared whenever the address changes, however it changed (the Back button, a link elsewhere).
  const [seenPath, setSeenPath] = React.useState(actualPath);
  if (seenPath !== actualPath) {
    setSeenPath(actualPath);
    setPressed(null);
  }
  const pathname = pressed ? pressed.href : actualPath;
  const { sections, setSection } = useSidebar();
  // The Team messages count keeps itself up to date; it is asked again on each new page, and whenever
  // the server's count changes, so neither stands out of date for long.
  const liveMessages = useLiveMessageCount(kind === "clinic" && counts?.messages !== undefined);
  const serverMessages = counts?.messages;
  React.useEffect(() => {
    if (kind === "clinic" && serverMessages !== undefined) refreshMessageCount();
  }, [kind, actualPath, serverMessages]);
  const shown = liveMessages !== null && counts ? { ...counts, messages: liveMessages } : counts;
  // An item with a role list is hidden from everyone else, and a group left empty goes with it.
  const groups = NAV[kind]
    .map((group) => ({ ...group, items: group.items.filter((item) => !item.roles || item.roles.some((role) => roles.includes(role))) }))
    .filter((group) => group.items.length > 0);
  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5">
      {groups.map((group, index) => {
        const holdsCurrent = group.items.some((item) => isCurrent(item, pathname));
        const closed = foldable && !!group.eyebrow && !(sections[group.eyebrow] ?? holdsCurrent);
        const waiting = group.items.reduce((sum, item) => sum + countOf(item, shown), 0);
        const listId = `nav-group-${index}`;
        return (
          <div key={group.eyebrow ?? index} className="flex flex-col gap-0.5">
            {group.eyebrow ? (
              collapsed ? (
                index > 0 ? <div className="mx-3 my-2.5 h-px bg-surface-inverse-border" aria-hidden /> : null
              ) : foldable ? (
                <button
                  type="button"
                  onClick={() => setSection(group.eyebrow!, closed)}
                  aria-expanded={!closed}
                  aria-controls={listId}
                  className="type-eyebrow flex items-center justify-between rounded-control px-3 pt-4.5 pb-2 text-left text-content-inverse-muted transition-colors duration-150 ease-out hover:text-content-inverse"
                >
                  {group.eyebrow}
                  <span className="flex items-center gap-2">
                    {/* A closed section still shows what is waiting in it. */}
                    {closed && waiting > 0 ? (
                      <Badge variant="accent" className="opacity-100">
                        {waiting}
                        <span className="sr-only"> waiting</span>
                      </Badge>
                    ) : null}
                    <ChevronDown aria-hidden className={cn("size-3.5 transition-transform duration-150 ease-out", closed && "-rotate-90")} />
                  </span>
                </button>
              ) : (
                <div className="type-eyebrow px-3 pt-4.5 pb-2 text-content-inverse-muted">{group.eyebrow}</div>
              )
            ) : null}
            <div id={listId} hidden={closed} className="flex flex-col gap-0.5">
              {group.items.map((item) => {
                const count = countOf(item, shown) || undefined;
                const body = collapsed ? (
                  <span className="relative">
                    <item.icon aria-hidden />
                    {count ? <span className="absolute -top-1 -right-1.5 size-2 rounded-round bg-accent" aria-hidden /> : null}
                    <span className="sr-only">
                      {item.label}
                      {count ? `, ${count}` : ""}
                    </span>
                  </span>
                ) : (
                  <>
                    <item.icon aria-hidden />
                    <span>{item.label}</span>
                    {count ? <Badge variant="accent" className="ml-auto opacity-100">{count}</Badge> : null}
                  </>
                );
                const shape = cn(rowClass, collapsed && "justify-center px-0");
                if (!item.href) {
                  return (
                    <ComingSoon key={item.label} className="block">
                      <span className={cn(shape, "cursor-not-allowed opacity-45")}>{body}</span>
                    </ComingSoon>
                  );
                }
                const current = isCurrent(item, pathname);
                const link = (
                  <Link
                    key={item.label}
                    href={item.href}
                    aria-current={current ? "page" : undefined}
                    onClick={(event) => {
                      const target = (item.href as string).split("#")[0];
                      // Only a press that leads to another page; one that stays here changes nothing.
                      if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && target !== actualPath) setPressed({ href: target, from: actualPath });
                    }}
                    className={cn(
                      shape,
                      "transition-colors duration-150 ease-out hover:bg-surface-inverse-raised hover:text-content-inverse",
                      current && "border-accent bg-surface-inverse-raised text-content-inverse",
                    )}
                  >
                    {body}
                  </Link>
                );
                return collapsed ? (
                  <Tooltip key={item.label}>
                    <TooltipTrigger asChild>{link}</TooltipTrigger>
                    <TooltipContent side="right">
                      {item.label}
                      {count ? ` (${count})` : ""}
                    </TooltipContent>
                  </Tooltip>
                ) : (
                  link
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

export { NavRows };
