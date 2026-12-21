import { useState, type ReactNode } from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import type { MenuEntry, MenuTargetKind } from "./menu";

function renderEntries(entries: MenuEntry[]): ReactNode {
  return entries.map((entry, index) => {
    if (entry.type === "separator") return <ContextMenuSeparator key={`separator-${index}`} />;
    if (entry.type === "submenu") {
      return (
        <ContextMenuSub key={entry.label}>
          <ContextMenuSubTrigger>{entry.label}</ContextMenuSubTrigger>
          <ContextMenuSubContent>{renderEntries(entry.entries)}</ContextMenuSubContent>
        </ContextMenuSub>
      );
    }
    return (
      <ContextMenuItem key={entry.label} onSelect={entry.select} className={entry.isDestructive ? "text-destructive" : undefined}>
        {entry.label}
      </ContextMenuItem>
    );
  });
}

/** One menu for a whole area. Elements opt in with data-menu-kind and data-menu-value. */
export function GitContextMenu(props: {
  className: string;
  children: ReactNode;
  entriesFor: (kind: MenuTargetKind, value: string) => MenuEntry[];
}) {
  const [entries, setEntries] = useState<MenuEntry[]>([]);
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          className={props.className}
          onContextMenu={(event) => {
            const marked = (event.target as HTMLElement).closest<HTMLElement>("[data-menu-kind]");
            const found = marked ? props.entriesFor(marked.dataset.menuKind as MenuTargetKind, marked.dataset.menuValue ?? "") : [];
            if (found.length === 0) {
              event.preventDefault();
              return;
            }
            setEntries(found);
          }}
        >
          {props.children}
        </div>
      </ContextMenuTrigger>
      {/* The menu closes after a dialog has opened, so it hands the focus to that dialog's first field. */}
      <ContextMenuContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          document.querySelector<HTMLElement>("[data-dialog-field]")?.focus();
        }}
      >
        {renderEntries(entries)}
      </ContextMenuContent>
    </ContextMenu>
  );
}
