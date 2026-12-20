// The once-a-day welcome popover: a polite nudge to report problems on
// GitHub and to rate the app on the Microsoft Store. The pure helpers here
// (the day it last showed, the reset-on-upgrade rule and the localized
// Store link) are kept apart from the DOM wiring so they are unit-testable.

export const ISSUES_URL = "https://github.com/8perezm/esuyo-markdown/issues";
export const MICROSOFT_STORE_ID = "9nfr3w513lvr";
/** Official Store URI that opens the Write-a-review dialog (Windows only). */
export const MICROSOFT_STORE_REVIEW_URL = "ms-windows-store://review/?ProductId=9NFR3W513LVR";

/** Where a language-only locale falls back to in the Store (hl/gl are tags). */
const DEFAULT_REGION = {
    en: "US",
    ja: "JP",
    ko: "KR",
    zh: "CN",
    pt: "PT",
    es: "ES",
    de: "DE",
    fr: "FR",
    it: "IT",
    ru: "RU",
    ar: "SA",
    hi: "IN",
};

/**
 * The Store page in the user's own language, e.g.
 * `https://apps.microsoft.com/detail/9nfr3w513lvr?hl=es-mx&gl=MX`.
 * The interface locale decides the language; a region comes from the
 * operating system's language when it is the same language, else from a
 * per-language default, so `hl` is always a language-region tag.
 */
export function microsoftStoreUrl(locale, systemLanguage = "") {
    const tag = String(locale || "en").replace(/_/g, "-").toLowerCase();
    const [base = "en", ...rest] = tag.split("-");
    const regionOf = (parts) => parts.find((p) => /^[a-z]{2}$/.test(p))?.toUpperCase();
    const system = String(systemLanguage || "").replace(/_/g, "-").toLowerCase().split("-");
    let region = regionOf(rest);
    if (!region && system[0] === base) region = regionOf(system.slice(1));
    if (!region) region = DEFAULT_REGION[base] || (base.length === 2 ? base.toUpperCase() : "");
    const hl = region ? `${base}-${region.toLowerCase()}` : base;
    return `https://apps.microsoft.com/detail/${MICROSOFT_STORE_ID}?hl=${hl}${region ? `&gl=${region}` : ""}`;
}

/** Local calendar day as `YYYY-MM-DD` (the popover is once per local day). */
export function welcomeDayKey(date = new Date()) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Whether the popover is due: turned on and not yet shown today. */
export function shouldShowWelcome(settings, today = welcomeDayKey()) {
    return settings?.show_welcome_popover !== false && settings?.welcome_popover_last_shown !== today;
}

/**
 * Reset the popover on install/upgrade: when the running version differs
 * from the one that last reset it, turn it back on and forget the shown day.
 * Mutates `settings`; returns true when it changed anything.
 */
export function reconcileWelcomePopoverVersion(settings, version) {
    if (!settings || !version || settings.welcome_popover_version === version) return false;
    settings.welcome_popover_version = version;
    settings.show_welcome_popover = true;
    settings.welcome_popover_last_shown = "";
    return true;
}

const $ = (id) => document.getElementById(id);

/**
 * Wires the `#welcome-overlay` dialog in index.html. `ctx` supplies the
 * shared settings object, persistence, the version, external-link opening,
 * the interface locale, and the dialog focus helpers from main.js.
 */
export function createWelcomePopover(ctx) {
    const overlay = $("welcome-overlay");
    if (!overlay) return { isOpen: () => false, close() {}, maybeShow: async () => false };

    const isOpen = () => !overlay.classList.contains("hidden");

    function close() {
        if (!isOpen()) return;
        overlay.classList.add("hidden");
        ctx.restoreFocus?.(overlay);
    }

    async function maybeShow() {
        const settings = ctx.settings();
        if (!settings || !shouldShowWelcome(settings)) return false;
        if (ctx.canShow && !ctx.canShow()) return false;
        // Stamp today before showing, so it stays once per day even if the
        // window is closed while the popover is up.
        settings.welcome_popover_last_shown = welcomeDayKey();
        ctx.persist?.();
        try {
            $("welcome-version").textContent = await ctx.getVersion();
        } catch {
            $("welcome-version").textContent = "";
        }
        overlay.classList.remove("hidden");
        // The focus trap focuses the footer's first (only) button: Close.
        ctx.trapFocus?.(overlay);
        return true;
    }

    $("welcome-close")?.addEventListener("click", close);
    $("welcome-close-x")?.addEventListener("click", close);
    $("welcome-issues")?.addEventListener("click", () => ctx.openExternal?.(ISSUES_URL));
    // Rating goes through the Store's review dialog where the platform
    // supports it (ctx.openRate, supplied by main.js); elsewhere the
    // localized web listing is the fallback.
    $("welcome-rate")?.addEventListener("click", async () => {
        // They answered the ask: don't show the popover again (unless they
        // turn it back on in Settings → Welcome, or a new version resets it).
        const settings = ctx.settings();
        if (settings) settings.show_welcome_popover = false;
        ctx.persist?.();
        if (ctx.openRate) return ctx.openRate();
        return ctx.openExternal?.(microsoftStoreUrl(ctx.getLocale?.(), typeof navigator !== "undefined" ? navigator.language : ""));
    });
    // Clicking outside the panel deliberately does not close it: the user
    // closes it with a button (Close or the ✕).

    return { isOpen, close, maybeShow };
}
