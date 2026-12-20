// Phase 2 settings page. All controls write straight into the shared settings
// object and call ctx.persist(); there is deliberately no Save button.
import { t, LOCALES, SYSTEM_LOCALE, resolveLocale, applyLocale } from "./i18n/index.js";
import { hydrateIcons } from "./icons.js";

const $ = (id) => document.getElementById(id);

export function createSettingsPage(ctx) {
    const page = $("settings-page");
    const findInput = $("settings-find");
    const sections = Array.from(page.querySelectorAll("section"));
    const navLinks = Array.from(page.querySelectorAll(".settings-nav a"));
    let open = false;
    let previousHash = "";

    function refresh() {
        hydrateIcons(page);
        const s = ctx.settings();

        // Theme
        page.querySelectorAll("[data-theme-opt]").forEach((b) => {
            b.setAttribute("aria-checked", String(b.dataset.themeOpt === s.theme));
        });

        // Page width
        page.querySelectorAll("[data-width]").forEach((b) => {
            b.setAttribute("aria-checked", String(b.dataset.width === s.page_width));
        });

        // Default zoom
        const zoomSelect = $("default-zoom-select");
        if (zoomSelect) zoomSelect.value = String(s.default_zoom ?? 100);

        // Fonts
        const fontMap = {
            default: ["font-default-select", "font-default-size", "Inter", 16],
            header: ["font-header-select", "font-header-size", "Merriweather", 26],
            code: ["font-code-select", "font-code-size", "JetBrains Mono", 14],
        };
        for (const [key, [selectId, sizeId, fallbackFont, fallbackSize]] of Object.entries(fontMap)) {
            const select = $(selectId);
            const size = $(sizeId);
            if (!select || !size) continue;
            const font = s[`${key}_font`] || fallbackFont;
            if (!Array.from(select.options).some((o) => o.value === font)) {
                const opt = document.createElement("option");
                opt.value = font;
                opt.textContent = font;
                select.insertBefore(opt, select.firstChild);
            }
            select.value = font;
            size.value = s[`${key}_font_size`] || fallbackSize;
        }
        updatePreview();

        // Editor
        $("open-mode-select").value = s.open_in_mode || "read";
        $("auto-save-checkbox").checked = s.auto_save !== false;
        $("auto-save-mode-select").value = s.auto_save_mode || "after_delay";
        $("spellcheck-checkbox").checked = s.spellcheck === true;
        $("format-bar-checkbox").checked = s.show_formatting_bar !== false;
        setSwitchState("auto-save-state", $("auto-save-checkbox").checked);
        setSwitchState("spellcheck-state", $("spellcheck-checkbox").checked);
        setSwitchState("format-bar-state", $("format-bar-checkbox").checked);
        $("autosave-when-card").classList.toggle("disabled", !$("auto-save-checkbox").checked);
        $("auto-save-mode-select").disabled = !$("auto-save-checkbox").checked;

        page.querySelectorAll("[data-bullet]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.bullet === (s.markdown_bullet || "-"))));
        page.querySelectorAll("[data-emphasis]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.emphasis === (s.markdown_emphasis || "*"))));
        page.querySelectorAll("[data-heading-style]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.headingStyle === (s.markdown_heading_style || "atx"))));

        // Files
        $("use-gitignore-checkbox").checked = s.use_gitignore !== false;
        $("hide-hidden-checkbox").checked = s.hide_hidden_folders !== false;
        $("tree-all-dirs-checkbox").checked = s.tree_show_all_dirs === true;
        $("restore-tabs-checkbox").checked = s.restore_tabs !== false;
        $("welcome-popover-checkbox").checked = s.show_welcome_popover !== false;
        setSwitchState("gitignore-state", $("use-gitignore-checkbox").checked);
        setSwitchState("hidden-state", $("hide-hidden-checkbox").checked);
        setSwitchState("all-dirs-state", $("tree-all-dirs-checkbox").checked);
        setSwitchState("restore-tabs-state", $("restore-tabs-checkbox").checked);
        setSwitchState("welcome-popover-state", $("welcome-popover-checkbox").checked);

        // Language
        const langSelect = $("language-select");
        if (langSelect && !langSelect.options.length) {
            const system = document.createElement("option");
            system.value = SYSTEM_LOCALE;
            system.textContent = t("settings.systemDefault");
            langSelect.appendChild(system);
            for (const { code, nativeName } of LOCALES) {
                const o = document.createElement("option");
                o.value = code;
                o.textContent = nativeName;
                langSelect.appendChild(o);
            }
        }
        if (langSelect) langSelect.value = s.locale ? resolveLocale(s.locale) : SYSTEM_LOCALE;
    }

    function setSwitchState(id, on) {
        const el = $(id);
        if (!el) return;
        el.textContent = t(on ? "settings.on" : "settings.off");
    }

    function updatePreview() {
        const preview = page.querySelector(".font-preview");
        if (!preview) return;
        const s = ctx.settings();
        const fallback = { "Source Sans 3": "sans-serif", Georgia: "serif", Merriweather: "Georgia, serif", "JetBrains Mono": "monospace", "Cascadia Code": "monospace", Consolas: "monospace", "Fira Code": "monospace" };
        for (const [kind, key, fallbackFont, fallbackSize] of [
            ["body", "default", "Inter", 16],
            ["head", "header", "Merriweather", 26],
            ["code", "code", "JetBrains Mono", 14],
        ]) {
            const family = s[`${key}_font`] || fallbackFont;
            const size = s[`${key}_font_size`] || fallbackSize;
            preview.style.setProperty(`--pf-${kind}`, `"${family}", ${fallback[family] || "sans-serif"}`);
            preview.style.setProperty(`--ps-${kind}`, `${size}px`);
        }
    }

    function showSection(id) {
        sections.forEach((s) => s.classList.toggle("active", s.id === id));
        navLinks.forEach((a) => a.classList.toggle("active", a.dataset.sec === id));
    }

    function route() {
        const id = (location.hash || "#appearance").slice(1);
        showSection(sections.some((s) => s.id === id) ? id : "appearance");
    }

    // ── Navigation ──
    function closePage() {
        if (!open) return false;
        open = false;
        page.classList.add("hidden");
        location.hash = previousHash || "";
        return true;
    }
    function closeSettings() {
        if (closePage()) ctx.close();
    }
    $("settings-back").addEventListener("click", closeSettings);
    window.addEventListener("hashchange", () => {
        if (open) route();
    });
    navLinks.forEach((a) => a.addEventListener("click", () => showSection(a.dataset.sec)));

    findInput.addEventListener("input", () => {
        const q = findInput.value.trim().toLowerCase();
        let visibleSections = 0;
        sections.forEach((section) => {
            let matches = false;
            section.querySelectorAll(".setting-card").forEach((card) => {
                const found = !q || card.textContent.toLowerCase().includes(q);
                card.classList.toggle("hidden", !found);
                if (found) matches = true;
            });
            section.querySelectorAll("h2, p.setting-desc, table").forEach((el) => {
                el.classList.toggle("hidden", Boolean(q) && !matches);
            });
            section.classList.toggle("hidden", Boolean(q) && !matches);
            if (!section.classList.contains("hidden")) visibleSections += 1;
        });
        navLinks.forEach((a) => {
            const section = sections.find((s) => s.id === a.dataset.sec);
            a.classList.toggle("hidden", Boolean(q) && section?.classList.contains("hidden"));
        });
        const empty = $("settings-find-empty");
        if (empty) empty.classList.toggle("hidden", !q || visibleSections > 0);
        if (q && visibleSections) {
            const first = sections.find((s) => !s.classList.contains("hidden"));
            if (first) {
                location.hash = first.id;
                showSection(first.id);
            }
        }
    });

    // ── Appearance ──
    page.querySelectorAll("[data-theme-opt]").forEach((b) =>
        b.addEventListener("click", () => {
            ctx.settings().theme = b.dataset.themeOpt;
            ctx.applyTheme(b.dataset.themeOpt);
            refresh();
            ctx.persist();
        })
    );
    page.querySelectorAll("[data-width]").forEach((b) =>
        b.addEventListener("click", () => {
            ctx.settings().page_width = b.dataset.width;
            ctx.applyPageWidth();
            refresh();
            ctx.persist();
        })
    );
    $("default-zoom-select").addEventListener("change", (e) => {
        ctx.settings().default_zoom = Number(e.target.value);
        ctx.applyDefaultZoom();
        ctx.persist();
    });

    // ── Fonts ──
    function bindFontSelect(id, key) {
        $(id).addEventListener("change", (e) => {
            ctx.applyFonts(key, e.target.value, null);
            updatePreview();
            ctx.persist();
        });
    }
    bindFontSelect("font-default-select", "default_font");
    bindFontSelect("font-header-select", "header_font");
    bindFontSelect("font-code-select", "code_font");

    function bindFontSize(id, key) {
        $(id).addEventListener("change", (e) => {
            const min = key === "header" ? 14 : 10;
            const max = key === "header" ? 48 : key === "code" ? 28 : 32;
            const n = Math.max(min, Math.min(max, Number(e.target.value) || min));
            e.target.value = n;
            ctx.applyFonts(`${key}_font`, null, n);
            updatePreview();
            ctx.persist();
        });
    }
    bindFontSize("font-default-size", "default");
    bindFontSize("font-header-size", "header");
    bindFontSize("font-code-size", "code");

    for (const [kind, minusId, plusId] of [["default", "font-default-minus", "font-default-plus"], ["header", "font-header-minus", "font-header-plus"], ["code", "font-code-minus", "font-code-plus"]]) {
        const step = (delta) => {
            const input = $(`font-${kind}-size`);
            input.value = Math.max(8, Math.min(48, Number(input.value) + delta));
            input.dispatchEvent(new Event("change"));
        };
        $(minusId).addEventListener("click", () => step(-1));
        $(plusId).addEventListener("click", () => step(1));
    }

    $("font-reset").addEventListener("click", () => {
        Object.assign(ctx.settings(), {
            default_font: "Inter", default_font_size: 16,
            header_font: "Merriweather", header_font_size: 26,
            code_font: "JetBrains Mono", code_font_size: 14,
        });
        ctx.applyFonts();
        refresh();
        ctx.persist();
    });

    // ── Editor ──
    $("open-mode-select").addEventListener("change", (e) => {
        ctx.settings().open_in_mode = e.target.value;
        ctx.persist();
    });
    $("auto-save-checkbox").addEventListener("change", (e) => {
        ctx.settings().auto_save = e.target.checked;
        setSwitchState("auto-save-state", e.target.checked);
        $("autosave-when-card").classList.toggle("disabled", !e.target.checked);
        $("auto-save-mode-select").disabled = !e.target.checked;
        ctx.onAutoSaveChanged();
        ctx.persist();
    });
    $("auto-save-mode-select").addEventListener("change", (e) => {
        ctx.settings().auto_save_mode = e.target.value;
        ctx.persist();
    });
    $("spellcheck-checkbox").addEventListener("change", (e) => {
        ctx.settings().spellcheck = e.target.checked;
        setSwitchState("spellcheck-state", e.target.checked);
        ctx.applySpellcheck();
        ctx.persist();
    });
    $("format-bar-checkbox").addEventListener("change", (e) => {
        ctx.settings().show_formatting_bar = e.target.checked;
        setSwitchState("format-bar-state", e.target.checked);
        ctx.applyFormattingBar();
        ctx.persist();
    });
    page.querySelectorAll("[data-bullet]").forEach((b) =>
        b.addEventListener("click", () => {
            ctx.settings().markdown_bullet = b.dataset.bullet;
            ctx.applyMarkdownStyle();
            refresh();
            ctx.persist();
        })
    );
    page.querySelectorAll("[data-emphasis]").forEach((b) =>
        b.addEventListener("click", () => {
            ctx.settings().markdown_emphasis = b.dataset.emphasis;
            ctx.applyMarkdownStyle();
            refresh();
            ctx.persist();
        })
    );
    page.querySelectorAll("[data-heading-style]").forEach((b) =>
        b.addEventListener("click", () => {
            ctx.settings().markdown_heading_style = b.dataset.headingStyle;
            ctx.applyMarkdownStyle();
            refresh();
            ctx.persist();
        })
    );

    // ── Files ──
    $("use-gitignore-checkbox").addEventListener("change", (e) => {
        ctx.settings().use_gitignore = e.target.checked;
        setSwitchState("gitignore-state", e.target.checked);
        ctx.rescan();
        ctx.onScanSettingsChanged?.();
        ctx.persist();
    });
    $("hide-hidden-checkbox").addEventListener("change", (e) => {
        ctx.settings().hide_hidden_folders = e.target.checked;
        setSwitchState("hidden-state", e.target.checked);
        ctx.rescan();
        ctx.onScanSettingsChanged?.();
        ctx.persist();
    });
    $("tree-all-dirs-checkbox").addEventListener("change", (e) => {
        ctx.settings().tree_show_all_dirs = e.target.checked;
        setSwitchState("all-dirs-state", e.target.checked);
        ctx.onViewChanged();
        ctx.persist();
    });
    $("restore-tabs-checkbox").addEventListener("change", (e) => {
        ctx.settings().restore_tabs = e.target.checked;
        setSwitchState("restore-tabs-state", e.target.checked);
        ctx.persist();
    });
    $("welcome-popover-checkbox").addEventListener("change", (e) => {
        ctx.settings().show_welcome_popover = e.target.checked;
        setSwitchState("welcome-popover-state", e.target.checked);
        ctx.persist();
    });

    // ── Language (applied live) ──
    $("language-select").addEventListener("change", async (e) => {
        ctx.settings().locale = e.target.value || null;
        await ctx.persist();
        applyLocale(ctx.settings().locale);
        ctx.onLocaleChanged();
        refresh();
    });
    // ── About ──
    $("copy-version").addEventListener("click", async () => {
        const version = await ctx.getVersion();
        try {
            await navigator.clipboard.writeText(`Esuyo Markdown ${version}`);
            ctx.notifyCopy(t("notify.versionCopied.title"));
        } catch (err) {
            console.warn("Clipboard unavailable:", err);
        }
    });
    page.querySelectorAll("a.link").forEach((link) => {
        link.addEventListener("click", async (e) => {
            e.preventDefault();
            await ctx.openExternal(link.href);
        });
    });

    refresh();

    return {
        isOpen: () => open,
        open() {
            if (open) return;
            open = true;
            previousHash = location.hash;
            page.classList.remove("hidden");
            refresh();
            route();
            $("settings-back").focus();
        },
        close: closeSettings,
        refresh,
        handleEscape() {
            if (!open) return false;
            closeSettings();
            return true;
        },
    };
}
