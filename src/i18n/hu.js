// Hungarian dictionary. Keys mirror en.js exactly.
export const messages = {
    "app.title": "Esuyo Markdown",

    // Felső sáv / menü
    "menu.tooltip": "Menü",
    "theme.toggle": "Téma váltása",
    "file.new": "Új fájl",
    "file.newTooltip": "Új fájl",
    "folder.reload": "Mappa újratöltése",
    "folder.open": "Mappa megnyitása",
    "action.save": "Mentés",
    "action.saveAs": "Mentés másként",
    "settings.title": "Beállítások",
    "menu.recentFolders": "Nemrég használt mappák",
    "menu.noRecentFolders": "Nincsenek nemrég használt mappák",
    "about.title": "Névjegy",
    "context.newFileHere": "Új Markdown-fájl létrehozása itt",

    // Fájlnézet / oldalsáv
    "view.group": "Fájlnavigációs nézet",
    "view.flatList": "Listanézet",
    "view.treeView": "Fanézet",
    "view.allDirs": "Összes mappa",
    "view.allDirsTooltip": "Markdown-fájlok nélküli mappák megjelenítése",
    "sidebar.toggle": "Oldalsáv átváltása",
    "sidebar.show": "Oldalsáv megjelenítése",
    "sidebar.hide": "Oldalsáv elrejtése",
    "tabs.ariaLabel": "Megnyitott fájlok",
    "tabs.close": "Lap bezárása",

    // Üres / üdvözlő / betöltési állapotok
    "empty.noFolderSelected": "Nincs kiválasztva mappa",
    "empty.noFolderHint": "Kattintson a \"Mappa megnyitása\" lehetőségre, és keressen Markdown-fájlokat tartalmazó könyvtárat.",
    "empty.noFilesFound": "Nem találhatók Markdown-fájlok",
    "empty.noFilesHint": "Ez a mappa nem tartalmaz .md vagy .markdown fájlokat.",
    "welcome.title": "Üdvözöljük az Esuyo Markdownban",
    "welcome.hint": "Nyisson meg egy mappát a Markdown-fájlok böngészéséhez és olvasásához.",
    "loading.scanning": "Mappa átvizsgálása...",

    // Olvasó / szerkesztő
    "editor.source": "Forráskód",
    "editor.edit": "Szerkesztés",
    "editor.placeholder": "Kezdjen el Markdownot írni...",
    "editor.sourcePlaceholder": "A Markdown-forrás szerkesztése...",
    "viewer.fileMissing": "A fájl már nem létezik: {file}",
    "viewer.missingSuffix": " (hiányzik)",
    "zoom.tooltip": "Nagyítás: Ctrl + egérkerék, Ctrl + / Ctrl -, Ctrl 0. Kattintson a 100 %-ra való visszaállításhoz.",
    "zoom.resetAria": "Nagyítás visszaállítása 100 %-ra",
    "zoom.normal": "Nagyítás: 100 % (normál). A módosításhoz használja a Ctrl + egérkereket vagy a Ctrl + / Ctrl - billentyűket.",
    "zoom.changed": "Nagyítás: {zoom} %. Kattintson vagy nyomja meg a Ctrl+0 billentyűt a 100 %-ra való visszaállításhoz.",

    // Gyakori műveletek
    "action.cancel": "Mégse",
    "file.delete": "Fájl törlése",

    // Párbeszédablakok
    "dialog.openFolder": "Válasszon Markdown-fájlokat tartalmazó mappát",

    // Figyelmeztetésekben megjelenő hibák
    "error.saveCancelled": "A {file} mentése nem sikerült. A művelet megszakadt.",
    "error.openFolder": "Hiba a mappa megnyitásakor: {error}",
    "error.createFile": "Hiba a fájl létrehozásakor: {error}",
    "error.deleteFile": "Hiba a fájl törlésekor: {error}",
    "error.saveFile": "A {file} mentése nem sikerült: {error}",
    "error.saveFileAs": "A fájl mentése nem sikerült: {error}",

    // Beállítások
    "settings.close": "Beállítások bezárása",
    "settings.fileDiscovery": "Fájlfelismerés",
    "settings.useGitignore": ".gitignore használata",
    "settings.useGitignoreHint": "A .gitignore által egyeztetett fájlok és mappák kihagyása. Vegye ki a pipát a figyelmen kívül hagyott fájlok listába való felvételéhez.",
    "settings.fonts": "Betűkészletek",
    "settings.bodyFont": "Törzsszöveg betűkészlete",
    "settings.headingFont": "Címsorok betűkészlete",
    "settings.codeFont": "Kód betűkészlete",
    "settings.size": "Méret",
    "settings.language": "Nyelv",
    "settings.displayLanguage": "Megjelenítési nyelv",
    "settings.languageHint": "A változások az alkalmazás újraindítása után lépnek érvénybe.",
    "settings.systemDefault": "Rendszer alapértelmezése",
    "fonts.sansSerif": "Sans-serif",
    "fonts.serif": "Serif",
    "fonts.monospace": "Monospace",

    // Névjegy (a licenc neve fordítatlan marad)
    "about.titleFull": "Az Esuyo Markdown névjegye",
    "about.close": "Bezárás",
    "about.version": "Verzió",
    "about.unknownVersion": "Ismeretlen",
    "about.license": "Licenc",
    "about.github": "GitHub-tároló",
    "about.store": "Microsoft Store",

    // Auto-save while editing
    "settings.editor": "Szerkesztő",
    "settings.autoSave": "Automatikus mentés",
    "settings.autoSaveHint": "A szerkesztési módban lévő, nem mentett változásokat tartalmazó fájlok automatikus mentése percenként egyszer.",

    // Dialogs, feedback and state labels (Phase 1)
    "action.discard": "Elvetés",
    "dialog.discard.title": "Elveti a(z) „{file}” módosításait?",
    "dialog.save.titleMany_one": "Menti a módosításokat {count} fájlban a bezárás előtt?",
    "dialog.save.titleMany_two": "Menti a módosításokat {count} fájlban a bezárás előtt?",
    "dialog.save.titleMany_few": "Menti a módosításokat {count} fájlban a bezárás előtt?",
    "dialog.save.titleMany_many": "Menti a módosításokat {count} fájlban a bezárás előtt?",
    "dialog.save.message": "Ha nem menti, a módosítások elvesznek.",
    "dialog.save.titleMany_other": "Menti a módosításokat {count} fájlon a bezárás előtt?",
    "dialog.save.title": "Menti a „{file}” módosításait?",
    "notify.error.title": "Valami elromlott.",
    "dialog.discard.keepEditing": "Folytasd a szerkesztést",
    "dialog.save.dontSave": "ne mentse",
    "dialog.recycle.confirm": "Menjen a Lomtárba",
    "dialog.discard.message": "A módosítások elvesznek. Ez nem vonható vissza.",
    "theme.state.light": "Világos téma",
    "notify.details": "Részletek",
    "theme.state.dark": "Sötét téma",
    "theme.state.system": "Rendszer téma",
    "dialog.recycle.message": "Később visszaállíthatja a Lomtárból.",
    "dialog.recycle.title": "Áthelyezi a(z) „{file}” fájlt a Lomtárba?",
    "notify.error.message": "A változtatások még mindig itt vannak. További információért ellenőrizze a részleteket.",
};
