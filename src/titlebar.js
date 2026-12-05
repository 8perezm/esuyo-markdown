// The custom title bar. The window is undecorated on Windows (see
// tauri.windows.conf.json), so the header row carries the caption buttons.
// Other platforms keep their native title bar and these stay hidden.

const $ = (id) => document.getElementById(id);

export function createTitleBar({ t, getWindow, invoke, listen, icon }) {
    const captions = $("window-captions");
    const maximize = $("caption-maximize");
    let appWindow = null;
    let custom = false;
    let maximized = false;
    let title = "";
    let lastBounds = "";

    function renderMaximize() {
        const label = t(maximized ? "window.restore" : "window.maximize");
        maximize.title = label;
        maximize.setAttribute("aria-label", label);
        maximize.querySelector("[data-icon]").innerHTML = icon(maximized ? "caption-restore" : "caption-maximize");
    }

    /**
     * Tells the backend where the maximise button is. On Windows 11 it lays a
     * native hit target over it, which is what opens Snap Layouts.
     */
    function reportBounds() {
        if (!custom) return;
        const rect = maximize.getBoundingClientRect();
        const bounds = { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
        const key = `${JSON.stringify(bounds)}@${window.devicePixelRatio}`;
        if (key === lastBounds || !rect.width) return;
        lastBounds = key;
        invoke("set_maximize_button_bounds", bounds)
            .catch((error) => console.warn("Snap Layouts unavailable:", error));
    }

    async function refreshState() {
        const next = await appWindow.isMaximized();
        if (next !== maximized) {
            maximized = next;
            renderMaximize();
        }
        lastBounds = "";
        reportBounds();
    }

    async function init() {
        try {
            appWindow = getWindow();
            custom = !(await appWindow.isDecorated());
        } catch (error) {
            console.warn("Window controls unavailable (browser preview?):", error);
            return;
        }
        if (title) appWindow.setTitle(title).catch(() => {});
        if (!custom) return;
        document.documentElement.classList.add("custom-titlebar");
        captions.classList.remove("hidden");
        renderMaximize();
        $("caption-minimize").addEventListener("click", () => appWindow.minimize());
        maximize.addEventListener("click", () => appWindow.toggleMaximize());
        // close() raises the close request, so unsaved work is still asked about.
        $("caption-close").addEventListener("click", () => appWindow.close());
        // The native hit target covers the button, so it reports hover and press.
        await listen("snap-hover", ({ payload }) => maximize.classList.toggle("hover", payload === true));
        await listen("snap-press", ({ payload }) => maximize.classList.toggle("pressed", payload === true));
        await appWindow.onResized(refreshState);
        window.addEventListener("resize", reportBounds);
        new ResizeObserver(reportBounds).observe($("menu-bar-row"));
        await refreshState();
    }

    function setTitle(next) {
        if (next === title) return;
        title = next;
        appWindow?.setTitle(next).catch((error) => console.warn("Failed to set the window title:", error));
    }

    return {
        init,
        setTitle,
        refresh: () => { if (custom) { renderMaximize(); lastBounds = ""; reportBounds(); } },
    };
}
