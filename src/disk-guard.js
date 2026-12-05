// Protects unsaved work against files that change on disk underneath a tab.
//
// `tab.content` is the last version read from or written to disk. The file is
// read again and compared with it before anything is written, so a change is
// caught even when the watcher event is late, missed, or arrives while a dialog
// is open. An unanswered change blocks saving until the user picks Reload or
// Keep mine, and "Keep mine" accepts only the version that was reported.

/** Version of a file that no longer exists. */
const MISSING = null;
/** Version of a file that exists but cannot be read as text. */
const UNREADABLE = Symbol("unreadable");

export function createDiskGuard({ invoke, notify, t, getMarkdown, onRaise, onReload, onKeep }) {
    async function read(path) {
        try {
            return await invoke("read_file", { filePath: path });
        } catch (error) {
            return String(error?.message || error).startsWith("File not found") ? MISSING : UNREADABLE;
        }
    }

    function dismiss(tab) {
        tab.conflictBar?.dismiss();
        tab.conflictBar = null;
    }

    /** Forget everything about earlier changes, e.g. after a save or reload. */
    function reset(tab) {
        dismiss(tab);
        tab.conflict = null;
        tab.keptVersion = undefined;
    }

    /**
     * Returns `{ version }` when the file differs from what the tab expects and
     * the user has not accepted that version, otherwise null.
     *
     * With `explicit` (a save the user asked for), a removed file is not a
     * conflict: writing it again cannot overwrite anyone's work.
     */
    async function findConflict(tab, { explicit = false } = {}) {
        const version = await read(tab.path);
        if (version === MISSING && explicit) return null;
        const expected = typeof version === "string" &&
            (tab.content === null || version === tab.content || version === getMarkdown(tab));
        if (expected) {
            // The file is back to something safe to overwrite.
            dismiss(tab);
            tab.conflict = null;
            return null;
        }
        if (tab.keptVersion !== undefined && tab.keptVersion === version) return null;
        return { version };
    }

    /** Show the "changed outside Esuyo" bar, unless it is already showing. */
    function raise(tab, conflict) {
        const unchanged = tab.conflict && tab.conflict.version === conflict.version;
        if (unchanged && tab.conflictBar?.element.isConnected) return;
        dismiss(tab);
        tab.conflict = conflict;
        onRaise(tab);
        const removed = conflict.version === MISSING;
        tab.conflictBar = notify({
            kind: "info",
            placement: "bar",
            timeout: 0,
            title: t("notify.externalChange.title"),
            message: t(removed ? "notify.externalRemoved.message" : "notify.externalChange.message",
                { file: tab.fileName }),
            actions: [
                {
                    label: t("notify.externalChange.reload"),
                    kind: "primary",
                    onClick: () => onReload(tab, conflict),
                },
                {
                    label: t("notify.externalChange.keepMine"),
                    onClick: () => {
                        tab.keptVersion = conflict.version;
                        tab.conflict = null;
                        tab.conflictBar = null;
                        onKeep(tab);
                    },
                },
            ],
        });
    }

    return { read, findConflict, raise, reset, isMissing: (version) => version === MISSING };
}
