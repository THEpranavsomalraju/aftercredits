"use client";

import { useState } from "react";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { sendBlock } from "@/lib/people/account";

type BlockWindowProps = {
  open: boolean;
  onClose: () => void;
  /** The signed-in person's id, as the server gave it. It goes back with the block (see SIGNED_IN_AS_HEADER). */
  account: string;
  /** Who is blocked. */
  username: string;
  /** Their name as the page shows it. */
  name: string;
  /** Runs once the block is saved. The window does not close itself: what comes next is the page's to decide. */
  onBlocked: () => void;
};

/**
 * Asks before a block is made, and says once what a block does. It is saved through PUT
 * /api/v1/people/:username/block. The person blocked is never told.
 */
export function BlockWindow({ open, onClose, account, username, name, onBlocked }: BlockWindowProps) {
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  async function block() {
    if (sending) return;
    setSending(true);
    setFailed(null);
    const sent = await sendBlock(account, username, true);
    setSending(false);
    if (sent.ok) onBlocked();
    else setFailed(sent.reason);
  }

  return (
    <Dialog open={open} onClose={onClose} title={`Block ${name}?`} small>
      <p className="text-soft">
        You won’t see each other’s reviews or profiles while signed in, and neither of you will follow the other. {name} isn’t told.
      </p>
      {failed && (
        <p role="alert" className="mt-3 text-sm">
          {failed}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={() => void block()} disabled={sending}>
          Block
        </Button>
        <Button variant="quiet" onClick={onClose} disabled={sending}>
          Cancel
        </Button>
      </div>
    </Dialog>
  );
}
