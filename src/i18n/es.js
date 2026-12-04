// Spanish dictionary. Keys mirror en.js exactly.
// CJK script hints in the font list stay as-is (they are already in their
// native script); the license name stays untranslated in every locale.

export const messages = {
    "app.title": "Esuyo Markdown",

    // Barra superior / menú
    "menu.tooltip": "Menú",
    "theme.toggle": "Cambiar tema",
    "file.new": "Nuevo archivo",
    "file.newTooltip": "Nuevo archivo",
    "folder.reload": "Recargar carpeta",
    "folder.open": "Abrir carpeta",
    "action.save": "Guardar",
    "action.saveAs": "Guardar como",
    "settings.title": "Configuración",
    "menu.recentFolders": "Carpetas recientes",
    "menu.noRecentFolders": "No hay carpetas recientes",
    "about.title": "Acerca de",
    "context.newFileHere": "Nuevo archivo Markdown aquí",

    // Vista de archivos / barra lateral
    "view.group": "Vista de navegación de archivos",
    "view.flatList": "Lista plana",
    "view.treeView": "Vista de árbol",
    "view.allDirs": "Todas las carpetas",
    "view.allDirsTooltip": "Mostrar carpetas sin archivos Markdown",
    "sidebar.toggle": "Alternar barra lateral",
    "sidebar.show": "Mostrar barra lateral",
    "sidebar.hide": "Ocultar barra lateral",
    "tabs.ariaLabel": "Archivos abiertos",
    "tabs.close": "Cerrar pestaña",

    // Estados vacíos / bienvenida / carga
    "empty.noFolderSelected": "No se ha seleccionado ninguna carpeta",
    "empty.noFolderHint": 'Haz clic en "Abrir carpeta" para buscar un directorio con archivos Markdown.',
    "empty.noFilesFound": "No se encontraron archivos Markdown",
    "empty.noFilesHint": "Esta carpeta no contiene archivos .md ni .markdown.",
    "welcome.title": "Bienvenido a Esuyo Markdown",
    "welcome.hint": "Abre una carpeta para explorar y leer archivos Markdown.",
    "loading.scanning": "Escaneando carpeta...",

    // Lector / editor
    "editor.source": "Código fuente",
    "editor.edit": "Editar",
    "editor.placeholder": "Empieza a escribir Markdown...",
    "editor.sourcePlaceholder": "Editar código fuente Markdown...",
    "viewer.fileMissing": "El archivo ya no existe: {file}",
    "viewer.missingSuffix": " (no disponible)",
    "zoom.tooltip": "Zoom: Ctrl + rueda del ratón, Ctrl + / Ctrl -, Ctrl 0. Haz clic para restablecer al 100 %.",
    "zoom.resetAria": "Restablecer zoom al 100 %",
    "zoom.normal": "Zoom: 100 % (normal). Ctrl + rueda del ratón o Ctrl + / Ctrl - para cambiar.",
    "zoom.changed": "Zoom: {zoom} %. Haz clic o pulsa Ctrl+0 para restablecer al 100 %.",

    // Acciones comunes
    "action.cancel": "Cancelar",
    "file.delete": "Eliminar archivo",

    // Diálogos
    "dialog.openFolder": "Selecciona una carpeta con archivos Markdown",

    // Errores mostrados en avisos
    "error.saveCancelled": "No se pudo guardar {file}. La operación se canceló.",
    "error.openFolder": "Error al abrir la carpeta: {error}",
    "error.createFile": "Error al crear el archivo: {error}",
    "error.deleteFile": "Error al eliminar el archivo: {error}",
    "error.saveFile": "No se pudo guardar {file}: {error}",
    "error.saveFileAs": "No se pudo guardar el archivo: {error}",

    // Configuración
    "settings.close": "Cerrar configuración",
    "settings.fileDiscovery": "Descubrimiento de archivos",
    "settings.useGitignore": "Usar .gitignore",
    "settings.useGitignoreHint": "Omitir archivos y carpetas coincidentes con .gitignore. Desmarca esta opción para incluir los archivos ignorados en la lista.",
    "settings.fonts": "Fuentes",
    "settings.bodyFont": "Fuente del cuerpo",
    "settings.headingFont": "Fuente de los títulos",
    "settings.codeFont": "Fuente del código",
    "settings.size": "Tamaño",
    "settings.language": "Idioma",
    "settings.displayLanguage": "Idioma de la interfaz",
    "settings.languageHint": "Los cambios se aplican después de que la aplicación se reinicie.",
    "settings.systemDefault": "Predeterminado del sistema",
    "fonts.sansSerif": "Sans-serif",
    "fonts.serif": "Serif",
    "fonts.monospace": "Monoespacio",

    // Acerca de (el nombre de la licencia no se traduce)
    "about.titleFull": "Acerca de Esuyo Markdown",
    "about.close": "Cerrar",
    "about.version": "Versión",
    "about.unknownVersion": "Desconocida",
    "about.license": "Licencia",
    "about.github": "Repositorio en GitHub",
    "about.store": "Microsoft Store",

    // Auto-save while editing
    "settings.editor": "Editor",
    "settings.autoSave": "Guardado automático",
    "settings.autoSaveHint": "Guardar automáticamente los archivos con cambios sin guardar en modo edición, una vez por minuto.",

    // Dialogs, feedback and state labels (Phase 1)
    "action.discard": "Descartar",
    "dialog.discard.keepEditing": "Sigue editando",
    "dialog.save.dontSave": "No guardar",
    "dialog.save.titleMany_one": "¿Guardar cambios en el archivo {count} antes de cerrarlo?",
    "dialog.save.titleMany_two": "¿Guardar cambios en el archivo {count} antes de cerrarlo?",
    "dialog.save.titleMany_few": "¿Guardar cambios en el archivo {count} antes de cerrarlo?",
    "dialog.save.titleMany_many": "¿Guardar cambios en el archivo {count} antes de cerrarlo?",
    "dialog.save.titleMany_other": "¿Guardar cambios en {count} archivos antes de cerrarlos?",
    "dialog.save.title": "¿Guardar cambios en “{archivo}”?",
    "dialog.save.message": "Si no guarda, sus cambios se perderán.",
    "dialog.discard.message": "Tus cambios se perderán. Esto no se puede deshacer.",
    "dialog.recycle.title": "¿Mover “{archivo}” a la Papelera de reciclaje?",
    "dialog.discard.title": "¿Descartar cambios en “{archivo}”?",
    "notify.error.title": "Algo salió mal.",
    "theme.state.dark": "Tema oscuro",
    "notify.details": "Detalles",
    "theme.state.system": "Tema del sistema",
    "theme.state.light": "Tema claro",
    "dialog.recycle.message": "Puedes restaurarlo desde la Papelera de reciclaje más tarde.",
    "notify.error.message": "Tus cambios todavía están aquí. Consulta los detalles para obtener más información.",
    "dialog.recycle.confirm": "Mover a la papelera de reciclaje",
};
