"use client";

import * as React from "react";
import { UserMinus, UserPlus, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ChatPerson } from "@/lib/data/messages";
import { addMembers, createChannel, openDirectMessage, removeMember, updateChannel, type MessageFormState } from "@/lib/messages/actions";

/** A filterable list of colleagues to tick. */
function PeoplePicker({ people, name, legend }: { people: ChatPerson[]; name: string; legend: string }) {
  const [filter, setFilter] = React.useState("");
  const shown = people.filter((p) => p.name.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="type-value mb-1.5 text-content">{legend}</legend>
      <Input type="search" aria-label="Find a colleague" placeholder="Find a colleague" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <div className="max-h-64 overflow-y-auto rounded-card border border-surface-border">
        {people.length === 0 ? <p className="type-small px-3 py-3 text-content-muted">There is nobody else to add.</p> : null}
        {people.map((person) => (
          <label
            key={person.id}
            className="type-table flex cursor-pointer items-center gap-3 border-b border-surface-border px-3 py-2.5 text-content last:border-b-0 hover:bg-surface-sunken"
            hidden={!shown.includes(person)}
          >
            <input type="checkbox" name={name} value={person.id} className="size-4 accent-secondary" />
            {person.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function FormError({ state }: { state: MessageFormState }) {
  return state.error ? (
    <p role="alert" className="type-small text-status-danger">
      {state.error}
    </p>
  ) : null;
}

function NewChannelForm({ people }: { people: ChatPerson[] }) {
  const [state, action, pending] = React.useActionState<MessageFormState, FormData>(createChannel, {});
  return (
    <form action={action} className="flex max-w-xl flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="channel-name">Name</Label>
        <Input id="channel-name" name="name" required maxLength={40} placeholder="front-desk" autoComplete="off" />
        <p className="type-small text-content-muted">Lower case, numbers and dashes. Spaces become dashes.</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="channel-topic">What it is for (optional)</Label>
        <Input id="channel-topic" name="topic" maxLength={250} />
      </div>
      <label className="type-table flex items-start gap-3 text-content">
        <input type="checkbox" name="private" className="mt-1 size-4 accent-secondary" />
        <span>
          Private channel
          <span className="type-small block text-content-muted">Only the people in it can see it or read it. Admins included.</span>
        </span>
      </label>
      <PeoplePicker people={people} name="members" legend="Add people now (optional)" />
      <FormError state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Creating" : "Create channel"}
        </Button>
      </div>
    </form>
  );
}

function NewDirectMessageForm({ people }: { people: ChatPerson[] }) {
  const [state, action, pending] = React.useActionState<MessageFormState, FormData>(openDirectMessage, {});
  return (
    <form action={action} className="flex max-w-xl flex-col gap-5">
      <PeoplePicker people={people} name="people" legend="Who is it with? Up to eight colleagues." />
      <p className="type-small text-content-muted">Only the people in a direct message can read it. Nobody can be added later: a different group is a new conversation.</p>
      <FormError state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Opening" : "Open conversation"}
        </Button>
      </div>
    </form>
  );
}

function AddMembersDialog({ channelId, people }: { channelId: string; people: ChatPerson[] }) {
  const [open, setOpen] = React.useState(false);
  const [state, action, pending] = React.useActionState<MessageFormState, FormData>(addMembers, {});
  const done = React.useRef<number | undefined>(undefined);
  React.useEffect(() => {
    if (state.sentAt && state.sentAt !== done.current) {
      done.current = state.sentAt;
      setOpen(false);
    }
  }, [state.sentAt]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <UserPlus aria-hidden />
          Add people
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add people</DialogTitle>
          <DialogDescription>They will see the channel and its earlier messages.</DialogDescription>
        </DialogHeader>
        <form action={action} className="flex flex-col gap-4">
          <input type="hidden" name="channel" value={channelId} />
          <PeoplePicker people={people} name="people" legend="Colleagues" />
          <FormError state={state} />
          <div>
            <Button type="submit" disabled={pending}>
              {pending ? "Adding" : "Add"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ChannelSettingsDialog({ channelId, name, topic, canManage }: { channelId: string; name: string; topic: string | null; canManage: boolean }) {
  const [open, setOpen] = React.useState(false);
  const [state, action, pending] = React.useActionState<MessageFormState, FormData>(updateChannel, {});
  const done = React.useRef<number | undefined>(undefined);
  React.useEffect(() => {
    if (state.sentAt && state.sentAt !== done.current) {
      done.current = state.sentAt;
      setOpen(false);
    }
  }, [state.sentAt]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          Settings
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Channel settings</DialogTitle>
          <DialogDescription>
            {canManage
              ? "Any member can change the topic. As the person who made the channel, or an admin, you can also rename or archive it. Archived channels and their messages are kept."
              : "Any member can change the topic. The person who made the channel, or an admin, can rename or archive it."}
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="flex flex-col gap-4">
          <input type="hidden" name="channel" value={channelId} />
          {canManage ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="settings-name">Name</Label>
              <Input id="settings-name" name="name" defaultValue={name} required maxLength={40} autoComplete="off" />
              <p className="type-small text-content-muted">Lower case, numbers and dashes. Earlier messages stay where they are.</p>
            </div>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="settings-topic">What it is for</Label>
            <Input id="settings-topic" name="topic" defaultValue={topic ?? ""} maxLength={250} />
          </div>
          <FormError state={state} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending}>
              Save
            </Button>
            {canManage ? (
              <Button
                type="submit"
                name="archive"
                value="yes"
                variant="outline"
                disabled={pending}
                onClick={(e) => {
                  if (!window.confirm("Archive this channel for everyone? It leaves the list; nothing is deleted.")) e.preventDefault();
                }}
              >
                Archive channel
              </Button>
            ) : null}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Who is in a conversation. In a private channel, its maker or an admin can take people out. */
function MembersDialog({ channelId, members, meId, canRemove }: { channelId: string; members: ChatPerson[]; meId: string; canRemove: boolean }) {
  const [state, action, pending] = React.useActionState<MessageFormState, FormData>(removeMember, {});
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          <Users aria-hidden />
          {members.length}
          <span className="sr-only">{members.length === 1 ? " member" : " members"}</span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Members</DialogTitle>
          <DialogDescription>
            {canRemove
              ? "Someone you take out of this private channel can no longer read it. Their earlier messages stay."
              : "Everyone who can read and write in this conversation."}
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-80 divide-y divide-surface-border overflow-y-auto rounded-card border border-surface-border">
          {members.map((person) => (
            <li key={person.id} className="type-table flex items-center justify-between gap-3 px-3 py-2 text-content">
              <span className="min-w-0 truncate">
                {person.name}
                {person.id === meId ? <span className="text-content-muted"> (you)</span> : null}
              </span>
              {canRemove && person.id !== meId ? (
                <form action={action}>
                  <input type="hidden" name="channel" value={channelId} />
                  <input type="hidden" name="person" value={person.id} />
                  <Button
                    type="submit"
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={(e) => {
                      if (!window.confirm(`Take ${person.name} out of this channel?`)) e.preventDefault();
                    }}
                  >
                    <UserMinus aria-hidden />
                    Remove<span className="sr-only"> {person.name}</span>
                  </Button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
        <FormError state={state} />
      </DialogContent>
    </Dialog>
  );
}

export { AddMembersDialog, ChannelSettingsDialog, MembersDialog, NewChannelForm, NewDirectMessageForm, PeoplePicker };
