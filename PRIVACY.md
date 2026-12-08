# Privacy Policy for Esuyo Markdown

**Last updated:** December 8, 2026

Esuyo Markdown is a desktop application that lets you browse and read markdown files on your computer. This privacy policy explains how the application handles your data.

## Data Collection

Esuyo Markdown **does not collect, store, or transmit any personal data**. The application operates entirely locally on your device.

### What the app accesses:

- **Markdown files (.md, .markdown)** — in folders you select with the folder picker, files you name in the save dialog, and files you open from your file manager. Opening a file from your file manager also lets the app read and save the other Markdown files in its folder and the folders below it, so that links between them work. The app reads these files to show them, and writes them when you save.
- **Pictures** — those stored with your documents, to show them. Pictures you paste or drop are saved beside the document, and Save As to another folder copies the document's pictures there.
- **App settings** — your preferences (theme, fonts, recent folders) are stored locally in a `settings.json` file in your system's app data directory. This data never leaves your device.

### What the app does NOT do:

- ❌ No user accounts or registration
- ❌ No telemetry, analytics, or crash reporting
- ❌ No internet communication at startup (bundled fonts are local — see below)
- ❌ No data sent to external servers
- ❌ No advertisements or tracking
- ❌ No cloud sync or backup
- ❌ No file content sent anywhere

## Network Access

The default fonts (Inter, Merriweather and JetBrains Mono) are bundled with the app, so startup is fully offline. If you pick a different font from the list in Settings, the app requests that font from **Google Fonts** (`fonts.googleapis.com`, `fonts.gstatic.com`); if the request fails it quietly falls back to a system font. No file content or settings are ever sent.

## File Deletion

When you use the "Delete" feature, the file is moved to your operating system's **Recycle Bin / Trash**. It is not permanently erased unless you empty the Trash separately.

## Third-Party Services

This application does not integrate any third-party analytics, advertising, or data processing services.

## Changes to This Policy

If this policy changes, the "Last updated" date at the top will be revised. Since the app does not connect to the internet, you can always find the latest version in the application's source repository.

## Contact

For questions about this privacy policy, please open an issue on the project's GitHub repository.
