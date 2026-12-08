// The one document-level key handler. Shortcuts come from the command registry;
// widgets (menus, the tree, tabs, the mode switch) keep only their own arrow
// keys, on their own elements.

import { latinKey } from "./commands.js";

function isTextEntry(target) {
    if (!(target instanceof HTMLElement)) return false;
    return target.tagName === "INPUT" || target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" || target.isContentEditable;
}

/**
 * The editor finds its own shortcuts (undo, redo, bold, italic, underline,
 * link) by the character typed. Also finds them by the key pressed, for layouts
 * that type other letters. Without this the WebView's undo runs instead of the
 * editor's, and can empty the document.
 */
export function bindEditorKeys(quill) {
    const { bindings } = quill.keyboard;
    for (const letter of "biukyz") {
        const code = letter.toUpperCase().charCodeAt(0);
        const found = [...(bindings[letter] ?? []), ...(bindings[letter.toUpperCase()] ?? [])];
        for (const binding of found) (bindings[code] ??= []).push({ ...binding, key: code });
    }
}

export function createKeyboard(ctx) {
    const { commands } = ctx;
    let lastCtrlK = 0;

    /** Keeps the WebView from acting on an app shortcut that is unavailable. */
    function block(e) {
        const cmd = commands.match(e);
        if (cmd && !cmd.native) e.preventDefault();
    }

    function onEscape(e) {
        if (e.defaultPrevented) return;
        if (ctx.menuBar.isOpen()) { ctx.menuBar.close(); return; }
        if (ctx.popup.isOpen()) { ctx.popup.close(true); return; }
        if (ctx.find.isOpen()) { ctx.find.close(); return; }
        // This Escape answered a dialog; it must not also leave the page.
        if (e.target.closest?.(".confirm-overlay")) return;
        ctx.settingsEscape();
    }

    /** Ctrl+K Ctrl+S. Returns true when the key belonged to the chord. */
    function chord(e) {
        const mod = e.ctrlKey || e.metaKey;
        const key = latinKey(e);
        if (mod && !e.shiftKey && !e.altKey && key === "k") {
            // With text selected in the editor, Ctrl+K means "insert link".
            if (ctx.linkKeyTaken()) return true;
            e.preventDefault();
            lastCtrlK = Date.now();
            return true;
        }
        if (mod && !e.shiftKey && key === "s" && Date.now() - lastCtrlK < 1500) {
            e.preventDefault();
            lastCtrlK = 0;
            commands.run("help.shortcuts");
            return true;
        }
        // Re-pressing Ctrl for the second chord key must not cancel it.
        if (!["control", "meta", "shift", "alt"].includes(key)) lastCtrlK = 0;
        return false;
    }

    function allowed(cmd, target) {
        const element = target instanceof HTMLElement ? target : null;
        const inRichText = Boolean(element?.closest(".ql-editor"));
        if (cmd.editorOnly) return inRichText;
        if (!isTextEntry(element) || cmd.always || cmd.inFields) return true;
        const inDocument = inRichText || Boolean(element.closest("textarea.source-editor-pane"));
        return Boolean(cmd.inEditor) && inDocument;
    }

    function onKeydown(e) {
        const mod = e.ctrlKey || e.metaKey;
        const key = latinKey(e);
        // Reloading the WebView would throw away every unsaved edit.
        if (key === "f5" || (mod && key === "r")) e.preventDefault();

        // Modal dialogs own the keyboard, including the menu bar's Alt keys;
        // shortcuts must not replace a pending question or act behind it.
        if (ctx.modalDialogOpen()) {
            if (e.key === "Escape") ctx.escapeDialog();
            block(e);
            return;
        }
        if (ctx.menuBar.handleKey(e)) { ctx.popup.close(); return; }
        if (ctx.palette.isOpen()) {
            if (e.key === "Escape") ctx.palette.close();
            block(e);
            return;
        }
        if (e.key === "Escape") { onEscape(e); return; }
        if (chord(e)) return;

        const cmd = commands.match(e);
        if (!cmd || cmd.native) return;
        const target = ctx.targetFromFocus();
        if (cmd.scope === "files") {
            if (!target?.file) return;
            e.preventDefault();
            // A held key must not walk down the list deleting files.
            if (!e.repeat) commands.run(cmd.id, { target });
            return;
        }
        if (!allowed(cmd, e.target)) return;
        e.preventDefault();
        commands.run(cmd.id, { target });
    }

    document.addEventListener("keydown", onKeydown);
    document.addEventListener("keyup", (e) => {
        if (!ctx.modalDialogOpen() && !ctx.palette.isOpen()) ctx.menuBar.handleAltKeyUp(e);
    });
}
