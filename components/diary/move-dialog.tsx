"use client";

import { useActionState } from "react";

import { FormMessage } from "@/components/profile/form-message";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { dayHeading } from "@/lib/calendar/time";
import { moveAppointment, type DiaryFormState } from "@/lib/diary/actions";

export type PendingMove = { appointmentId: string; patientName: string; staffId: string; staffName: string; day: string; time: string };

const initial: DiaryFormState = {};

/** Asks before a dragged booking is moved, because the patient is told. */
export function MoveDialog({ move, onClose }: { move: PendingMove | null; onClose: () => void }) {
  const [state, action, pending] = useActionState(moveAppointment, initial);
  const done = Boolean(state.saved);
  return (
    <Dialog open={move !== null} onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent>
        {move ? (
          <form action={action} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Move {move.patientName}?</DialogTitle>
              <DialogDescription>
                To {dayHeading(move.day)} at {move.time} with {move.staffName}. The patient is told where their settings allow, and the clinician&apos;s calendar is updated.
              </DialogDescription>
            </DialogHeader>
            <input type="hidden" name="appointmentId" value={move.appointmentId} />
            <input type="hidden" name="staffId" value={move.staffId} />
            <input type="hidden" name="day" value={move.day} />
            <input type="hidden" name="time" value={move.time} />
            <FormMessage state={state} />
            <DialogFooter>
              {done ? (
                <Button type="button" onClick={onClose}>
                  Close
                </Button>
              ) : (
                <>
                  <Button type="button" variant="outline" onClick={onClose}>
                    Cancel
                  </Button>
                  <Button type="submit" loading={pending}>
                    Move it
                  </Button>
                </>
              )}
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
