// Non-blocking feedback: an inline info bar above the document, or a toast at
// the bottom centre. Errors use one friendly sentence; the raw error string is
// kept behind a "Details" disclosure and in the console, never in an alert().
import { t } from "./i18n/index.js";

const ICONS = {
    info: "ℹ",
    error: "⛔",
    success: "✓",
};

function contentNode() {
    return document.getElementById("content") || document.body;
}

function toastHost() {
    let host = document.getElementById("notify-toasts");
    if (!host) {
        host = document.createElement("div");
        host.id = "notify-toasts";
        host.className = "notify-toasts";
        document.body.appendChild(host);
    }
    return host;
}

function icon(kind) {
    const el = document.createElement("span");
    el.className = `notify-icon notify-icon-${kind}`;
    el.setAttribute("aria-hidden", "true");
    el.textContent = ICONS[kind] || ICONS.info;
    return el;
}

function copy(title, message) {
    const el = document.createElement("div");
    el.className = "notify-copy";
    if (title) {
        const strong = document.createElement("strong");
        strong.textContent = title;
        el.appendChild(strong);
    }
    if (message) {
        const span = document.createElement("span");
        span.textContent = message;
        el.appendChild(span);
    }
    return el;
}

function detailsNode(details) {
    if (!details) return null;
    const el = document.createElement("details");
    el.className = "notify-details";
    const summary = document.createElement("summary");
    summary.textContent = t("notify.details");
    const pre = document.createElement("pre");
    pre.textContent = String(details);
    el.append(summary, pre);
    return el;
}

/**
 * Show a notification.
 *
 * @param {object} opts
 * @param {"info"|"error"|"success"} [opts.kind]
 * @param {"bar"|"toast"} [opts.placement] defaults to "bar" for errors
 * @param {string} [opts.title]
 * @param {string} [opts.message]
 * @param {string} [opts.details] raw technical detail, hidden by default
 * @param {Array<{label:string, kind?:string, onClick:Function}>} [opts.actions]
 * @param {number} [opts.timeout] ms before auto-dismiss; 0 keeps it visible
 */
export function notify({
    kind = "info",
    placement,
    title = "",
    message = "",
    details = null,
    actions = [],
    timeout = 0,
} = {}) {
    placement = placement || (kind === "error" ? "bar" : "toast");
    // The document area is hidden behind the settings page, bars and all.
    if (document.body.classList.contains("settings-open")) placement = "toast";

    const el = document.createElement("div");
    el.className = `notify notify-${placement} notify-${kind}`;
    el.setAttribute("role", kind === "error" ? "alert" : "status");
    el.append(icon(kind), copy(title, message));

    const detailsEl = detailsNode(details);
    if (detailsEl) el.appendChild(detailsEl);

    if (actions.length) {
        const bar = document.createElement("div");
        bar.className = "notify-actions";
        for (const action of actions) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "btn" + (action.kind ? ` ${action.kind}` : "");
            btn.textContent = action.label;
            btn.addEventListener("click", async () => {
                dismiss();
                await action.onClick?.();
            });
            bar.appendChild(btn);
        }
        el.appendChild(bar);
    }

    const dismissBtn = document.createElement("button");
    dismissBtn.type = "button";
    dismissBtn.className = "btn icon-btn notify-dismiss";
    dismissBtn.textContent = "×";
    dismissBtn.setAttribute("aria-label", t("about.close"));
    dismissBtn.addEventListener("click", () => dismiss());
    el.appendChild(dismissBtn);

    let timer = null;
    function dismiss() {
        if (timer) clearTimeout(timer);
        el.remove();
    }
    el.dismiss = dismiss;

    if (placement === "toast") {
        toastHost().appendChild(el);
    } else {
        const parent = contentNode();
        const viewer = document.getElementById("markdown-viewer");
        // Above the document, below the tab strip.
        parent.insertBefore(el, viewer);
    }

    if (timeout > 0) timer = setTimeout(dismiss, timeout);
    return { element: el, dismiss };
}

/** Friendly, translated error feedback with the raw error behind Details. */
export function notifyError(error, opts = {}) {
    const text = error && error.message ? error.message : String(error ?? "");
    console.error("[Esuyo Markdown]", text, error);
    return notify({
        kind: "error",
        placement: opts.placement || "bar",
        title: t("notify.error.title"),
        message: t("notify.error.message"),
        details: text || null,
        actions: opts.actions || [],
        timeout: opts.timeout || 0,
    });
}
