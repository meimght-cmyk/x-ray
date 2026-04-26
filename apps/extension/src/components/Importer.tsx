import { useRef, type ChangeEvent, type ReactElement } from 'react';

interface ImporterProps {
  onImportFile: (file: File) => Promise<void> | void;
  onImportArchive: (file: File) => Promise<void> | void;
  onImportSamples: () => Promise<void> | void;
  onClearAll: () => Promise<void> | void;
  busy: boolean;
  message?: string | undefined;
  errorMessage?: string | undefined;
}

export function Importer(props: ImporterProps): ReactElement {
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const archiveInputRef = useRef<HTMLInputElement | null>(null);

  const handleJsonChange = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await props.onImportFile(file);
    } finally {
      if (jsonInputRef.current) jsonInputRef.current.value = '';
    }
  };

  const handleArchiveChange = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await props.onImportArchive(file);
    } finally {
      if (archiveInputRef.current) archiveInputRef.current.value = '';
    }
  };

  return (
    <div className="importer">
      <input
        ref={jsonInputRef}
        type="file"
        accept="application/json,.json"
        onChange={(e) => void handleJsonChange(e)}
        style={{ display: 'none' }}
      />
      <input
        ref={archiveInputRef}
        type="file"
        accept=".js,application/javascript"
        onChange={(e) => void handleArchiveChange(e)}
        style={{ display: 'none' }}
      />
      <button
        type="button"
        className="btn"
        disabled={props.busy}
        onClick={() => archiveInputRef.current?.click()}
        title="Drop a follower.js or following.js from your X data archive"
      >
        Import X archive (.js)…
      </button>
      <button
        type="button"
        className="btn"
        disabled={props.busy}
        onClick={() => jsonInputRef.current?.click()}
        title="Drop a JSON file produced by the browser-capture script"
      >
        Import JSON file…
      </button>
      <button
        type="button"
        className="btn btn-ghost"
        disabled={props.busy}
        onClick={() => void props.onImportSamples()}
      >
        Load samples
      </button>
      <button
        type="button"
        className="btn btn-ghost"
        disabled={props.busy}
        onClick={() => void props.onClearAll()}
      >
        Clear all data
      </button>
      <div className="importer-spacer" />
      {props.message !== undefined && props.message !== '' ? (
        <span className="import-message">{props.message}</span>
      ) : null}
      {props.errorMessage !== undefined && props.errorMessage !== '' ? (
        <span className="import-error">{props.errorMessage}</span>
      ) : null}
    </div>
  );
}
