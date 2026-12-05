//! Windows 11 Snap Layouts for the custom title bar.
//!
//! Windows only offers the layout flyout over something that answers
//! `WM_NCHITTEST` with `HTMAXBUTTON`. The web view covers the whole client
//! area, so a small child window is placed over the HTML maximise button. It
//! answers the hit test, performs the click, and reports hover and press back
//! so the button underneath can still draw them.
//!
//! Elsewhere the command does nothing: those platforms keep native title bars.

/// Where the maximise button is, in CSS pixels relative to the web view.
#[tauri::command]
pub fn set_maximize_button_bounds(
    window: tauri::WebviewWindow,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        let target = window.clone();
        window
            .run_on_main_thread(move || {
                if let Err(error) = native::place(&target, x, y, width, height) {
                    eprintln!("Snap Layouts unavailable: {error}");
                }
            })
            .map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        let _ = (window, x, y, width, height);
        Ok(())
    }
}

#[cfg(windows)]
mod native {
    use std::sync::atomic::{AtomicIsize, Ordering};
    use tauri::Emitter;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows_sys::Win32::Graphics::Gdi::ValidateRect;
    use windows_sys::Win32::UI::HiDpi::GetDpiForWindow;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        TrackMouseEvent, TME_LEAVE, TME_NONCLIENT, TRACKMOUSEEVENT,
    };
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, GetWindowRect, IsZoomed, PostMessageW, SetWindowPos, HTMAXBUTTON,
        HTTRANSPARENT, HWND_TOP, SC_MAXIMIZE, SC_RESTORE, SWP_NOACTIVATE, SWP_SHOWWINDOW,
        WM_ERASEBKGND, WM_NCDESTROY, WM_NCHITTEST, WM_NCLBUTTONDBLCLK, WM_NCLBUTTONDOWN,
        WM_NCLBUTTONUP, WM_NCMOUSELEAVE, WM_PAINT, WM_SYSCOMMAND, WS_CHILD, WS_CLIPSIBLINGS,
        WS_MAXIMIZEBOX, WS_VISIBLE,
    };

    const SUBCLASS_ID: usize = 1;
    /// Left to the window's own resize border, at 96 DPI.
    const RESIZE_BORDER: i32 = 4;

    /// The overlay of the one window, or 0 before it exists.
    static OVERLAY: AtomicIsize = AtomicIsize::new(0);

    struct State {
        window: tauri::WebviewWindow,
        parent: HWND,
        hovering: bool,
    }

    pub fn place(
        window: &tauri::WebviewWindow,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
    ) -> Result<(), String> {
        let parent = window.hwnd().map_err(|e| e.to_string())?.0 as HWND;
        let mut overlay = OVERLAY.load(Ordering::SeqCst) as HWND;
        if overlay.is_null() {
            overlay = create(window, parent)?;
            OVERLAY.store(overlay as isize, Ordering::SeqCst);
        }
        // SAFETY: both handles belong to this thread's live windows.
        unsafe {
            let scale = f64::from(GetDpiForWindow(parent).max(96)) / 96.0;
            let to_pixels = |value: f64| (value * scale).round() as i32;
            if SetWindowPos(
                overlay,
                HWND_TOP,
                to_pixels(x),
                to_pixels(y),
                to_pixels(width),
                to_pixels(height),
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            ) == 0
            {
                return Err("the overlay could not be positioned".into());
            }
        }
        Ok(())
    }

    fn create(window: &tauri::WebviewWindow, parent: HWND) -> Result<HWND, String> {
        let class: Vec<u16> = "STATIC\0".encode_utf16().collect();
        // SAFETY: `class` is NUL-terminated and outlives the call; the state box
        // is owned by the subclass and freed when the window is destroyed.
        unsafe {
            let overlay = CreateWindowExW(
                0,
                class.as_ptr(),
                std::ptr::null(),
                // Without the maximise box style the hit test is answered but no
                // flyout appears.
                WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS | WS_MAXIMIZEBOX,
                0,
                0,
                0,
                0,
                parent,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null(),
            );
            if overlay.is_null() {
                return Err("the overlay window could not be created".into());
            }
            let state = Box::into_raw(Box::new(State {
                window: window.clone(),
                parent,
                hovering: false,
            }));
            if SetWindowSubclass(overlay, Some(procedure), SUBCLASS_ID, state as usize) == 0 {
                drop(Box::from_raw(state));
                return Err("the overlay window could not be subclassed".into());
            }
            Ok(overlay)
        }
    }

    unsafe extern "system" fn procedure(
        hwnd: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        id: usize,
        data: usize,
    ) -> LRESULT {
        let state = &mut *(data as *mut State);
        match message {
            // Draws nothing: the HTML button shows through.
            WM_ERASEBKGND => return 1,
            WM_PAINT => {
                ValidateRect(hwnd, std::ptr::null());
                return 0;
            }
            WM_NCHITTEST => {
                // The top edge still resizes a window that is not maximised.
                let mut rect: RECT = std::mem::zeroed();
                let pointer_y = i32::from((lparam >> 16) as i16);
                let border = RESIZE_BORDER * GetDpiForWindow(state.parent).max(96) as i32 / 96;
                if IsZoomed(state.parent) == 0
                    && GetWindowRect(state.parent, &mut rect) != 0
                    && pointer_y < rect.top + border
                {
                    return HTTRANSPARENT as LRESULT;
                }
                if !state.hovering {
                    state.hovering = true;
                    let _ = state.window.emit("snap-hover", true);
                    let mut track = TRACKMOUSEEVENT {
                        cbSize: std::mem::size_of::<TRACKMOUSEEVENT>() as u32,
                        dwFlags: TME_LEAVE | TME_NONCLIENT,
                        hwndTrack: hwnd,
                        dwHoverTime: 0,
                    };
                    TrackMouseEvent(&mut track);
                }
                return HTMAXBUTTON as LRESULT;
            }
            WM_NCMOUSELEAVE => {
                state.hovering = false;
                let _ = state.window.emit("snap-hover", false);
                let _ = state.window.emit("snap-press", false);
                return 0;
            }
            // Swallowed so Windows does not draw its own classic button.
            WM_NCLBUTTONDOWN | WM_NCLBUTTONDBLCLK if wparam == HTMAXBUTTON as WPARAM => {
                let _ = state.window.emit("snap-press", true);
                return 0;
            }
            WM_NCLBUTTONUP if wparam == HTMAXBUTTON as WPARAM => {
                let _ = state.window.emit("snap-press", false);
                let command = if IsZoomed(state.parent) != 0 {
                    SC_RESTORE
                } else {
                    SC_MAXIMIZE
                };
                PostMessageW(state.parent, WM_SYSCOMMAND, command as WPARAM, 0);
                return 0;
            }
            WM_NCDESTROY => {
                RemoveWindowSubclass(hwnd, Some(procedure), id);
                OVERLAY.store(0, Ordering::SeqCst);
                drop(Box::from_raw(data as *mut State));
            }
            _ => {}
        }
        DefSubclassProc(hwnd, message, wparam, lparam)
    }
}
