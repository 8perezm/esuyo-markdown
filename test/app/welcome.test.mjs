// The once-a-day welcome popover: shown once a day, off when turned off in
// settings, and back on after an upgrade. Pure pieces are tested directly.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { startApp } from "./harness.mjs";
import {
    ISSUES_URL,
    MICROSOFT_STORE_REVIEW_URL,
    microsoftStoreUrl,
    reconcileWelcomePopoverVersion,
    shouldShowWelcome,
    welcomeDayKey,
} from "../../src/welcome.js";

const files = { "a.md": "# Hello\n\nSome text.\n" };
const today = welcomeDayKey();
const yesterday = welcomeDayKey(new Date(Date.now() - 86400000));

let app;
before(async () => { app = await startApp(); });
after(async () => { await app?.stop(); });

const shown = () => app.run(() => !document.querySelector("#welcome-overlay").classList.contains("hidden"));
const isShown = () => !document.querySelector("#welcome-overlay").classList.contains("hidden");
const saved = () => app.run(() => window.__disk.settings());

describe("the Microsoft Store link", () => {
    test("uses the interface language, with the OS region when it matches", () => {
        assert.equal(microsoftStoreUrl("es", "es-MX"), "https://apps.microsoft.com/detail/9nfr3w513lvr?hl=es-mx&gl=MX");
        assert.equal(microsoftStoreUrl("en", "en-GB"), "https://apps.microsoft.com/detail/9nfr3w513lvr?hl=en-gb&gl=GB");
        assert.equal(microsoftStoreUrl("pt-BR", "pt-BR"), "https://apps.microsoft.com/detail/9nfr3w513lvr?hl=pt-br&gl=BR");
    });

    test("falls back to a default region for a bare language", () => {
        assert.equal(microsoftStoreUrl("de", ""), "https://apps.microsoft.com/detail/9nfr3w513lvr?hl=de-de&gl=DE");
        assert.equal(microsoftStoreUrl("en", "es-ES"), "https://apps.microsoft.com/detail/9nfr3w513lvr?hl=en-us&gl=US");
        assert.equal(microsoftStoreUrl("ja", "en-US"), "https://apps.microsoft.com/detail/9nfr3w513lvr?hl=ja-jp&gl=JP");
    });
});

describe("the daily and upgrade rules", () => {
    test("shows once a day, and not when turned off", () => {
        assert.equal(shouldShowWelcome({ show_welcome_popover: true, welcome_popover_last_shown: yesterday }, today), true);
        assert.equal(shouldShowWelcome({ show_welcome_popover: true, welcome_popover_last_shown: today }, today), false);
        assert.equal(shouldShowWelcome({ show_welcome_popover: false, welcome_popover_last_shown: yesterday }, today), false);
        assert.equal(shouldShowWelcome({}, today), true);
    });

    test("a new version turns it back on and forgets the day", () => {
        const settings = { show_welcome_popover: false, welcome_popover_last_shown: today, welcome_popover_version: "0.0.0" };
        assert.equal(reconcileWelcomePopoverVersion(settings, "0.0.1"), true);
        assert.deepEqual(settings, { show_welcome_popover: true, welcome_popover_last_shown: "", welcome_popover_version: "0.0.1" });
        assert.equal(reconcileWelcomePopoverVersion(settings, "0.0.1"), false);
        assert.equal(reconcileWelcomePopoverVersion(settings, null), false);
    });
});

describe("the popover", () => {
    test("shows the name, version and both calls to action, once today", async () => {
        await app.open(files, "a.md", { welcome_popover_last_shown: yesterday, welcome_popover_version: "0.0.0" });
        await app.until(isShown, "the welcome popover");
        const text = await app.run(() => document.querySelector("#welcome-overlay").textContent);
        assert.match(text, /Esuyo Markdown/);
        assert.match(text, /Version 0\.0\.0/);
        assert.match(text, /open source/);
        assert.match(text, /rate us on the Microsoft Store/);
        const buttons = await app.run(() => [...document.querySelectorAll("#welcome-overlay button")].map((b) => b.textContent.trim()));
        assert.ok(buttons.some((b) => b.includes("Open an issue")), buttons.join(" | "));
        assert.ok(buttons.some((b) => b.includes("Rate on the Microsoft Store")), buttons.join(" | "));
        assert.ok(!buttons.some((b) => b.includes("show again")), buttons.join(" | "));
        // The rating ask comes first and is the blue (primary) button; the
        // issues button is plain.
        const order = await app.run(() => {
            const overlay = document.querySelector("#welcome-overlay");
            const rate = overlay.querySelector("#welcome-rate");
            const issues = overlay.querySelector("#welcome-issues");
            return {
                rateFirst: !!(rate.compareDocumentPosition(issues) & Node.DOCUMENT_POSITION_FOLLOWING),
                ratePrimary: rate.classList.contains("primary"),
                issuesPrimary: issues.classList.contains("primary"),
                hasDontShow: !!overlay.querySelector("#welcome-dont-show"),
            };
        });
        assert.deepEqual(order, { rateFirst: true, ratePrimary: true, issuesPrimary: false, hasDontShow: false });
        // Shown means stamped today, on the shared settings disk.
        assert.equal((await saved()).welcome_popover_last_shown, welcomeDayKey());
        // Clicking outside the panel, or pressing Escape, does not close
        // it: only a button does.
        await app.run(() => document.querySelector("#welcome-overlay").dispatchEvent(new MouseEvent("click", { bubbles: true })));
        assert.equal(await shown(), true);
        await app.run(() => document.activeElement.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        ));
        await app.sleep(200);
        assert.equal(await shown(), true);
        // Closing it keeps it closed for the rest of the day.
        await app.run(() => document.querySelector("#welcome-close").click());
        assert.equal(await shown(), false);
    });

    test("stays hidden when already shown today or turned off", async () => {
        await app.open(files, "a.md", { welcome_popover_last_shown: today, welcome_popover_version: "0.0.0" });
        await app.sleep(400);
        assert.equal(await shown(), false);
        await app.open(files, "a.md", { show_welcome_popover: false, welcome_popover_last_shown: yesterday, welcome_popover_version: "0.0.0" });
        await app.sleep(400);
        assert.equal(await shown(), false);
    });

    test("an upgrade turns it back on", async () => {
        await app.open(files, "a.md", {
            show_welcome_popover: false,
            welcome_popover_last_shown: today,
            welcome_popover_version: "0.0.0-old",
        });
        await app.until(isShown, "the welcome popover after an upgrade");
        const settings = await saved();
        assert.equal(settings.show_welcome_popover, true);
        assert.equal(settings.welcome_popover_version, "0.0.0");
    });

    test("clicking Rate turns the popover off", async () => {
        await app.open(files, "a.md", { welcome_popover_last_shown: yesterday, welcome_popover_version: "0.0.0" });
        await app.until(isShown, "the welcome popover");
        await app.run(() => document.querySelector("#welcome-rate").click());
        await app.sleep(300);
        assert.equal((await saved()).show_welcome_popover, false);
    });

    test("the settings switch reflects and changes the setting", async () => {
        await app.open(files, "a.md", { show_welcome_popover: false, welcome_popover_last_shown: today, welcome_popover_version: "0.0.0" });
        await app.shortcut(",", "Comma");
        await app.until(
            () => !document.querySelector("#settings-page")?.classList.contains("hidden"),
            "settings to open",
        );
        await app.run(() => document.querySelector('a[data-sec="welcome-settings"]').click());
        const before = await app.run(() => document.querySelector("#welcome-popover-checkbox").checked);
        assert.equal(before, false);
        assert.equal(await app.run(() => document.querySelector("#welcome-popover-checkbox").closest("section").id), "welcome-settings");
        await app.run(() => {
            const box = document.querySelector("#welcome-popover-checkbox");
            box.checked = true;
            box.dispatchEvent(new Event("change", { bubbles: true }));
        });
        await app.sleep(300);
        assert.equal((await saved()).show_welcome_popover, true);
        assert.match(await app.run(() => document.querySelector("#welcome-popover-checkbox").closest(".setting-card").textContent), /welcome popover/i);
    });
});

test("the issues button points at GitHub issues", () => {
    assert.equal(ISSUES_URL, "https://github.com/8perezm/esuyo-markdown/issues");
});

test("the rate button uses the official Store review URI", () => {
    assert.equal(MICROSOFT_STORE_REVIEW_URL, "ms-windows-store://review/?ProductId=9NFR3W513LVR");
});
