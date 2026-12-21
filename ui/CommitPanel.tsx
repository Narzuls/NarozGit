import type { CommitDetails } from "../contract";
import { FileRow, formatDate } from "./shared";

export function CommitPanel(props: {
  details: CommitDetails;
  selectedPath: string | null;
  onSelectFile: (path: string, previousPath: string | null) => void;
}) {
  const { details } = props;

  return (
    <div className="space-y-3">
      <pre className="whitespace-pre-wrap text-xs">{details.message}</pre>
      <p className="text-xs text-muted-foreground">
        {details.authorName} &lt;{details.authorEmail}&gt;, {formatDate(details.authoredAt)}
        <br />
        <span className="font-mono">{details.hash}</span>
      </p>
      <p className="text-xs text-muted-foreground">Right-click the commit in the graph for actions.</p>
      <div>
        {details.files.map((file) => (
          <FileRow key={file.path} status={file.status} path={file.path} isSelected={props.selectedPath === file.path} onSelect={() => props.onSelectFile(file.path, file.previousPath)} />
        ))}
      </div>
    </div>
  );
}
