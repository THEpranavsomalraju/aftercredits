"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/button";
import { CheckRow } from "@/components/check-row";
import { Dialog } from "@/components/dialog";
import { TextInput, Textarea } from "@/components/field";
import { LIST_DESCRIPTION_MAX_CHARS, LIST_NAME_MAX_CHARS } from "@/lib/config";
import { tidyName } from "@/lib/lists/model";
import type { ListDetails } from "@/lib/lists/use-lists";

type ListDetailsWindowProps = {
  open: boolean;
  onClose: () => void;
  /** The window's heading: "New list" or "Edit list". */
  title: string;
  /** The words on the button that keeps the details. */
  action: string;
  /** What the fields start with. Empty for a new list. */
  start?: ListDetails;
  /** Called with the details when the person keeps them. The window then closes. */
  onSave: (details: ListDetails) => void;
};

/**
 * A list's name, description and whether it is ranked. The same window makes a
 * new list and edits one. Give it a new `key` each time it opens, so it starts
 * from `start` and not from what was typed last time.
 */
export function ListDetailsWindow({ open, onClose, title, action, start, onSave }: ListDetailsWindowProps) {
  const [name, setName] = useState(start?.name ?? "");
  const [description, setDescription] = useState(start?.description ?? "");
  const [ranked, setRanked] = useState(start?.ranked ?? false);
  const nameId = useId();
  const descriptionId = useId();

  function save(event: FormEvent) {
    event.preventDefault();
    if (tidyName(name) === "") return;
    onSave({ name, description, ranked });
    onClose();
  }

  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <form onSubmit={save} className="mt-2 grid gap-4">
        <div>
          <label htmlFor={nameId} className="text-sm text-soft">
            Name
          </label>
          <TextInput
            id={nameId}
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={LIST_NAME_MAX_CHARS}
            autoComplete="off"
            required
            className="mt-1.5"
          />
        </div>
        <div>
          <label htmlFor={descriptionId} className="text-sm text-soft">
            Description, if you want one
          </label>
          <Textarea
            id={descriptionId}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={LIST_DESCRIPTION_MAX_CHARS}
            className="mt-1.5 min-h-24!"
          />
        </div>
        <CheckRow
          label="Ranked"
          explanation="Number the films, with your first choice at the top."
          checked={ranked}
          onChange={setRanked}
        />
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={tidyName(name) === ""}>
            {action}
          </Button>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
