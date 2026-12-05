import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Bell, BellOff, ChevronLeft, Hash, Lock, LogOut, Users } from "lucide-react";
import { z } from "zod";

import { Conversation } from "@/components/messages/conversation";
import { AddMembersDialog, ChannelSettingsDialog, MembersDialog } from "@/components/messages/forms";
import { PinnedDialog } from "@/components/messages/pinned";
import { Button } from "@/components/ui/button";
import { getCurrentUser } from "@/lib/auth/session";
import { getChannel, getMessages, getPinnedMessages, getStaffPeople, getThread } from "@/lib/data/messages";
import { joinChannel, leaveChannel, setMuted } from "@/lib/messages/actions";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Messages · The Schoeman Clinic" };

/** One conversation. Opening it marks it read. */
export default async function ConversationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ thread?: string }> }) {
  const [{ id }, { thread }] = await Promise.all([params, searchParams]);
  if (!z.uuid().safeParse(id).success) notFound();
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const channel = await getChannel(id, user.id);
  if (!channel) notFound();
  const threadId = thread && z.uuid().safeParse(thread).success ? thread : null;
  const [messages, threadMessages, staff, pins] = await Promise.all([
    getMessages(id, user.id),
    threadId ? getThread(id, threadId, user.id) : Promise.resolve(null),
    getStaffPeople(),
    getPinnedMessages(id, user.id),
  ]);
  if (channel.isMember) {
    const supabase = await createClient();
    await supabase.rpc("mark_chat_read", { _channel: id });
  }

  const Icon = channel.kind === "dm" ? Users : channel.isPrivate ? Lock : Hash;
  const canPost = channel.isMember && !channel.archived;
  const notMembers = staff.filter((p) => !channel.members.some((m) => m.id === p.id));
  // The maker of a channel, or an admin in it, renames and archives it, and takes people out of a private one.
  const canManage = channel.kind === "channel" && channel.isMember && (channel.createdBy === user.id || user.isAdmin);
  const memberNames = channel.members.map((m) => m.name);

  return (
    <div className="flex h-[calc(100dvh-var(--spacing-topbar)-6.5rem)] min-h-[28rem] flex-col">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-surface-border pb-4">
        <div className="min-w-0">
          <Link href="/clinic/messages" prefetch={false} className="type-small mb-1 inline-flex items-center gap-1 text-secondary shell:hidden">
            <ChevronLeft aria-hidden className="size-4" />
            All conversations
          </Link>
          <h1 className="type-section-title flex items-center gap-2">
            <Icon aria-hidden className="size-5 shrink-0 text-content-muted" />
            <span className="truncate">{channel.kind === "dm" ? channel.label : channel.name}</span>
          </h1>
          <p className="type-small mt-1 text-content-muted">
            {channel.topic ? `${channel.topic} · ` : ""}
            {channel.members.length} {channel.members.length === 1 ? "member" : "members"}
            {channel.kind === "dm" || channel.isPrivate ? " · only the people in it can read it" : " · open to the team"}
            {channel.archived ? " · archived" : ""}
            {channel.muted ? " · muted" : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <PinnedDialog pins={pins} memberNames={memberNames} canUnpin={canPost} />
          <MembersDialog channelId={id} members={channel.members} meId={user.id} canRemove={canManage && channel.isPrivate && !channel.archived} />
          {channel.isMember ? (
            <form action={setMuted}>
              <input type="hidden" name="channel" value={id} />
              <input type="hidden" name="muted" value={channel.muted ? "no" : "yes"} />
              <Button type="submit" size="sm" variant="ghost" title={channel.muted ? "Muted: not counted as unread, and only direct mentions reach the bell" : undefined}>
                {channel.muted ? <BellOff aria-hidden /> : <Bell aria-hidden />}
                {channel.muted ? "Unmute" : "Mute"}
              </Button>
            </form>
          ) : null}
          {channel.kind === "channel" && !channel.archived ? (
            channel.isMember ? (
              <>
                <AddMembersDialog channelId={id} people={notMembers} />
                <ChannelSettingsDialog channelId={id} name={channel.name ?? ""} topic={channel.topic} canManage={canManage} />
                <form action={leaveChannel}>
                  <input type="hidden" name="channel" value={id} />
                  <Button type="submit" size="sm" variant="ghost">
                    <LogOut aria-hidden />
                    Leave
                  </Button>
                </form>
              </>
            ) : (
              <form action={joinChannel}>
                <input type="hidden" name="channel" value={id} />
                <Button type="submit" size="sm">
                  Join channel
                </Button>
              </form>
            )
          ) : null}
        </div>
      </header>

      <Conversation
        channelId={id}
        label={channel.label}
        meId={user.id}
        members={channel.members}
        canPost={canPost}
        initialMessages={messages}
        initialThread={threadMessages}
        threadId={threadId}
        lastReadAt={channel.lastReadAt}
      />
      {!channel.isMember && !channel.archived ? <p className="type-small pt-3 text-content-muted">Join the channel to write in it.</p> : null}
    </div>
  );
}
