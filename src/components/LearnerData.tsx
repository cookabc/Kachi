import { type ChangeEvent, useState } from "react";
import type { LearnerState } from "../domain";
import { Sheet } from "../screens/Sheet";
import {
  exportLearnerData,
  INCOMPATIBLE_LEARNER_FILE,
  readLearnerBackup,
  STALE_LEARNER_STATE,
  saveLearnerState,
} from "../storage";
import type { UiText } from "../ui";

export interface BackupActions {
  canImport: boolean;
  onRestore: (state: LearnerState) => void;
  onConflict: () => void;
}

export function LearnerData({
  state,
  t,
  canImport,
  onRestore,
  onConflict,
}: BackupActions & { state: LearnerState; t: UiText }) {
  const [backup, setBackup] = useState<LearnerState | null>(null);
  const [importing, setImporting] = useState(false);

  const downloadExport = async () => {
    const blob = await exportLearnerData(state);
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = `kachi-learning-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 30_000);
  };

  const applyBackup = async (snapshot: LearnerState) => {
    setImporting(true);
    try {
      await saveLearnerState(snapshot);
      onRestore(snapshot);
      setBackup(null);
      alert(t.me.imported);
    } catch (error) {
      if (error instanceof Error && error.message === STALE_LEARNER_STATE) {
        setBackup(null);
        onConflict();
      } else alert(t.me.importFailed);
    } finally {
      setImporting(false);
    }
  };

  const onImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = "";
    setImporting(true);
    try {
      const snapshot = await readLearnerBackup(file);
      if (
        state.seenConceptIds.length ||
        state.attempts.length ||
        state.completedLessonIds.length ||
        state.xp ||
        state.streak ||
        Object.keys(state.mastery).length
      ) {
        setBackup(snapshot);
      } else {
        await applyBackup(snapshot);
      }
    } catch (error) {
      const incompatible = error instanceof Error && error.message === INCOMPATIBLE_LEARNER_FILE;
      alert(incompatible ? t.me.importInvalid : t.me.importFailed);
    } finally {
      setImporting(false);
    }
  };

  return (
    <>
      <section className="panel">
        <h2 className="display">{t.me.data}</h2>
        <p className="muted">{t.me.dataCopy}</p>
        <div className="foot-row">
          <button type="button" className="btn btn-white btn-grow" onClick={downloadExport}>
            {t.me.exportBtn}
          </button>
          {canImport && (
            <label className="btn btn-white btn-grow file-btn">
              {t.me.importBtn}
              <input type="file" accept="application/json" onChange={onImport} />
            </label>
          )}
        </div>
      </section>

      {importing && !backup && (
        <Sheet label={t.me.importBtn} closeLabel={t.close} onClose={() => {}} busy>
          <p role="status">{t.loading}</p>
        </Sheet>
      )}
      {backup && (
        <Sheet
          busy={importing}
          label={t.me.replace}
          closeLabel={t.close}
          onClose={() => !importing && setBackup(null)}
        >
          <p className="sheet-copy">{t.me.replaceWarning}</p>
          <table className="backup-comparison">
            <thead>
              <tr>
                <td />
                <th scope="col">{t.me.lessons}</th>
                <th scope="col">{t.me.xp}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">{t.me.current}</th>
                <td>{state.completedLessonIds.length}</td>
                <td>{state.xp}</td>
              </tr>
              <tr>
                <th scope="row">{t.me.backup}</th>
                <td>{backup.completedLessonIds.length}</td>
                <td>{backup.xp}</td>
              </tr>
            </tbody>
          </table>
          <button type="button" className="btn btn-white btn-sm" onClick={downloadExport}>
            {t.me.exportBtn}
          </button>
          <div className="foot-row">
            <button
              type="button"
              disabled={importing}
              className="btn btn-white"
              onClick={() => setBackup(null)}
            >
              {t.me.cancel}
            </button>
            <button
              type="button"
              disabled={importing}
              className="btn btn-ink btn-grow"
              onClick={() => void applyBackup(backup)}
            >
              {t.me.replace}
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
