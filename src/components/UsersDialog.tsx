import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { formatDateTime } from "../lib/collection";
import type { UserSummary } from "../lib/repository";
import type { Locale } from "../i18n";

interface UsersDialogProps {
  open: boolean;
  locale: Locale;
  /** Lokaler owner der aktuellen Anfrage (`meta.user`). */
  currentUser: string | null;
  onClose: () => void;
  onList: () => Promise<UserSummary[]>;
  onAdd: (username: string) => Promise<void>;
  onDelete: (username: string) => Promise<void>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Admin-Ansicht der lokalen owner.
 *
 * Identität kommt aus Authentik; hier werden nur die lokalen users-Zeilen
 * verwaltet. Löschen entfernt ausschließlich die Zeile: Sammlungsdaten
 * bleiben dem owner erhalten und kommen beim nächsten SSO-Login zurück.
 */
export function UsersDialog({
  open,
  locale,
  currentUser,
  onClose,
  onList,
  onAdd,
  onDelete,
}: UsersDialogProps) {
  const { t } = useLingui();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [username, setUsername] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  /** Zeile, deren Löschen per zweitem Klick bestätigt werden muss. */
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;

    if (dialog === null) {
      return;
    }

    if (open && !dialog.open) {
      setUsers([]);
      setUsername("");
      setLoading(false);
      setSaving(false);
      setDeleting(null);
      setConfirming(null);
      setError(null);
      dialog.showModal();
      loadUsers().catch(() => {
        // Fehler landet bereits im Dialogzustand.
      });
    }

    if (!open && dialog.open) {
      dialog.close();
    }
    // Der Effekt hängt bewusst nur an `open`: geladen wird beim Öffnen,
    // spätere Änderungen der Callbacks lösen kein erneutes Laden aus.
  }, [open]);

  async function loadUsers() {
    setLoading(true);
    setConfirming(null);
    setError(null);

    try {
      setUsers(await onList());
    } catch (listError) {
      setError(errorMessage(listError));
    } finally {
      setLoading(false);
    }
  }

  async function handleAdd() {
    // Die API normalisiert ebenfalls (trim, lowercase); so stimmt die
    // Anzeige schon vor der Antwort.
    const name = username.trim().toLowerCase();

    if (name === "") {
      return;
    }

    setUsername(name);
    setSaving(true);
    setError(null);

    try {
      await onAdd(name);
      setUsername("");
      await loadUsers();
    } catch (addError) {
      setError(errorMessage(addError));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(target: string) {
    setDeleting(target);
    setError(null);

    try {
      await onDelete(target);
      await loadUsers();
    } catch (deleteError) {
      setError(errorMessage(deleteError));
    } finally {
      setDeleting(null);
      setConfirming(null);
    }
  }

  const adminCount = users.filter((user) => user.admin).length;

  return (
    <dialog
      ref={dialogRef}
      className="modal"
      aria-labelledby="users-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (open) {
          onClose();
        }
      }}
    >
      <div className="modal-box max-w-2xl">
        <h2 id="users-title" className="card-title text-lg">
          <Trans>Benutzer</Trans>
        </h2>
        <p className="mt-1 mb-4 text-sm opacity-70">
          <Trans>
            Lokale Owner der Sammlung. Angemeldet wird über Authentik; Löschen
            entfernt nur die lokale Zeile, Sammlungsdaten bleiben erhalten.
          </Trans>
        </p>

        {loading ? (
          <div className="flex items-center gap-2 py-4">
            <span className="loading loading-spinner loading-sm" aria-hidden="true" />
            <span className="text-sm opacity-70">
              <Trans>Benutzer werden geladen…</Trans>
            </span>
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {users.map((user) => {
              const isSelf = user.username === currentUser;
              const isLastAdmin = user.admin && adminCount === 1;

              return (
                <li
                  key={user.username}
                  className="flex flex-wrap items-center gap-2 rounded-box bg-base-200 px-3 py-2"
                >
                  <span className="font-semibold">{user.username}</span>
                  {user.admin && (
                    <span className="badge badge-primary badge-sm">
                      <Trans>Admin</Trans>
                    </span>
                  )}
                  {isSelf && (
                    <span className="badge badge-ghost badge-sm">
                      <Trans>Du</Trans>
                    </span>
                  )}
                  <span className="text-xs opacity-70">
                    <Trans>
                      {user.rows} Zeilen · {user.series} Reihen ·{" "}
                      {user.isbnMappings} ISBN
                    </Trans>
                  </span>
                  <span className="text-xs opacity-60">
                    {formatDateTime(user.createdAt, locale)}
                  </span>
                  <button
                    type="button"
                    className={
                      confirming === user.username
                        ? "btn btn-xs btn-error ml-auto"
                        : "btn btn-xs btn-error btn-outline ml-auto"
                    }
                    disabled={isSelf || isLastAdmin || deleting !== null}
                    title={
                      isSelf
                        ? t`Der eigene Account kann nicht gelöscht werden.`
                        : isLastAdmin
                          ? t`Der letzte Admin kann nicht gelöscht werden.`
                          : undefined
                    }
                    onClick={() => {
                      // Erster Klick fragt nach, erst der zweite löscht.
                      if (confirming !== user.username) {
                        setConfirming(user.username);
                        return;
                      }

                      setConfirming(null);
                      handleDelete(user.username).catch(() => {
                        // Fehler landet bereits im Dialogzustand.
                      });
                    }}
                  >
                    {deleting === user.username && (
                      <span
                        className="loading loading-spinner loading-xs"
                        aria-hidden="true"
                      />
                    )}
                    {confirming === user.username ? (
                      <Trans>Wirklich löschen?</Trans>
                    ) : (
                      <Trans>Löschen</Trans>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {error !== null && (
          <div role="alert" className="alert alert-error alert-soft mt-4">
            <span>{error}</span>
          </div>
        )}

        <form
          className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            handleAdd().catch(() => {
              // Fehler landet bereits im Dialogzustand.
            });
          }}
        >
          <label className="flex-1">
            <span className="label-text text-xs">
              <Trans>Benutzername</Trans>
            </span>
            <input
              type="text"
              className="input w-full"
              value={username}
              maxLength={40}
              placeholder={t`z. B. max.mustermann`}
              onChange={(event) => setUsername(event.target.value)}
            />
          </label>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={saving || username.trim() === ""}
          >
            {saving && (
              <span className="loading loading-spinner loading-sm" aria-hidden="true" />
            )}
            <Trans>Anlegen</Trans>
          </button>
        </form>

        <div className="modal-action">
          <button type="button" className="btn" onClick={onClose}>
            <Trans>Schließen</Trans>
          </button>
        </div>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="submit" onClick={onClose}>
          <Trans>Schließen</Trans>
        </button>
      </form>
    </dialog>
  );
}
