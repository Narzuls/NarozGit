import { useState } from "react";
import type { GitAction } from "../contract";
import { ActionButton } from "./shared";

export type DialogRequest = {
  title: string;
  description: string;
  confirmLabel: string;
  isDestructive?: boolean;
  inputs?: { label: string; initialValue: string }[];
  buildAction: (values: string[]) => GitAction;
};

export function ActionDialog(props: { request: DialogRequest; onCancel: () => void; onConfirm: (action: GitAction) => void }) {
  const { request } = props;
  const inputs = request.inputs ?? [];
  const [values, setValues] = useState(() => inputs.map((input) => input.initialValue));
  const isIncomplete = values.some((value) => value.trim() === "");
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/80">
      <form
        className="w-96 space-y-3 rounded-lg border border-border bg-card p-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!isIncomplete) props.onConfirm(request.buildAction(values.map((value) => value.trim())));
        }}
      >
        <h2 className="text-sm font-semibold">{request.title}</h2>
        <p className="text-xs text-muted-foreground">{request.description}</p>
        {inputs.map((input, index) => (
          <label key={input.label} className="block text-xs">
            {input.label}
            <input
              autoFocus={index === 0}
              data-dialog-field
              className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1"
              value={values[index]}
              onChange={(event) => setValues(values.map((value, position) => (position === index ? event.target.value : value)))}
            />
          </label>
        ))}
        <div className="flex justify-end gap-2">
          <ActionButton onClick={props.onCancel}>Cancel</ActionButton>
          <button
            type="submit"
            disabled={isIncomplete}
            className={`rounded-md border border-border bg-muted px-2 py-1 text-xs disabled:opacity-50 ${request.isDestructive ? "text-destructive" : ""}`}
          >
            {request.confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
