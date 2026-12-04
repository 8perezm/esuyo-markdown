// Nepali (Devanagari) dictionary. Keys mirror en.js exactly.
export const messages = {
    "app.title": "Esuyo Markdown",

    // Top bar / menu
    "menu.tooltip": "मेनु",
    "theme.toggle": "थिम परिवर्तन गर्नुहोस्",
    "file.new": "नयाँ फाइल",
    "file.newTooltip": "नयाँ फाइल",
    "folder.reload": "फोल्डर रिफ्रेस गर्नुहोस्",
    "folder.open": "फोल्डर खोल्नुहोस्",
    "action.save": "सेभ गर्नुहोस्",
    "action.saveAs": "फरक नामले सेभ गर्नुहोस्",
    "settings.title": "सेटिङहरू",
    "menu.recentFolders": "हालैका फोल्डरहरू",
    "menu.noRecentFolders": "कुनै हालैको फोल्डर छैन",
    "about.title": "बारेमा",
    "context.newFileHere": "यहाँ नयाँ Markdown फाइल",

    // File view / sidebar
    "view.group": "फाइल नेभिगेसन दृश्य",
    "view.flatList": "समतल सूची",
    "view.treeView": "रूख दृश्य",
    "view.allDirs": "सबै फोल्डरहरू",
    "view.allDirsTooltip": "Markdown फाइल नभएका फोल्डरहरू पनि देखाउनुहोस्",
    "sidebar.toggle": "साइडबार टगल गर्नुहोस्",
    "sidebar.show": "साइडबार देखाउनुहोस्",
    "sidebar.hide": "साइडबार लुकाउनुहोस्",
    "tabs.ariaLabel": "खुला फाइलहरू",
    "tabs.close": "ट्याब बन्द गर्नुहोस्",

    // Empty / welcome / loading states
    "empty.noFolderSelected": "कुनै फोल्डर चयन गरिएको छैन",
    "empty.noFolderHint": "Markdown फाइलहरू भएको डाइरेक्टरी खोज्न \"Open Folder\" मा क्लिक गर्नुहोस्।",
    "empty.noFilesFound": "कुनै Markdown फाइल फेला परेन",
    "empty.noFilesHint": "यस फोल्डरमा कुनै .md वा .markdown फाइल छैन।",
    "welcome.title": "Esuyo Markdown मा स्वागत छ",
    "welcome.hint": "Markdown फाइलहरू हेर्न र पढ्न एक फोल्डर खोल्नुहोस्।",
    "loading.scanning": "फोल्डर स्क्यान गर्दै...",

    // Reader / editor
    "editor.source": "स्रोत",
    "editor.edit": "सम्पादन गर्नुहोस्",
    "editor.placeholder": "Markdown लेख्न सुरु गर्नुहोस्...",
    "editor.sourcePlaceholder": "कच्चा Markdown स्रोत सम्पादन गर्नुहोस्...",
    "viewer.fileMissing": "फाइल अब अवस्थित छैन: {file}",
    "viewer.missingSuffix": " (हराइरहेको)",
    "zoom.tooltip": "जुम: Ctrl + माउस ह्विल, Ctrl + / Ctrl -, Ctrl 0। 100% मा रिसेट गर्न क्लिक गर्नुहोस्।",
    "zoom.resetAria": "जुम 100% मा रिसेट गर्नुहोस्",
    "zoom.normal": "जुम: 100% (सामान्य)। परिवर्तन गर्न Ctrl + माउस ह्विल वा Ctrl + / Ctrl - प्रयोग गर्नुहोस्।",
    "zoom.changed": "जुम: {zoom}%। 100% मा रिसेट गर्न क्लिक गर्नुहोस् वा Ctrl+0 थिच्नुहोस्।",

    // Common actions
    "action.cancel": "रद्द गर्नुहोस्",
    "file.delete": "फाइल मेटाउनुहोस्",

    // Dialogs
    "dialog.openFolder": "Markdown फाइलहरू भएको फोल्डर चयन गर्नुहोस्",

    // Errors surfaced in alerts
    "error.saveCancelled": "{file} सेभ गर्न असफल भयो। कार्य रद्द गरियो।",
    "error.openFolder": "फोल्डर खोल्दा त्रुटि: {error}",
    "error.createFile": "फाइल सिर्जना गर्दा त्रुटि: {error}",
    "error.deleteFile": "फाइल मेटाउँदा त्रुटि: {error}",
    "error.saveFile": "{file} सेभ गर्न असफल भयो: {error}",
    "error.saveFileAs": "फाइल सेभ गर्न असफल भयो: {error}",

    // Settings
    "settings.close": "सेटिङहरू बन्द गर्नुहोस्",
    "settings.fileDiscovery": "फाइल पत्ता लगाउने",
    "settings.useGitignore": ".gitignore प्रयोग गर्नुहोस्",
    "settings.useGitignoreHint": ".gitignore सँग मेल खाने फाइल र फोल्डरहरू छोड्नुहोस्। सूचीमा बेवास्ता गरिएका फाइलहरू समावेश गर्न चेक हटाउनुहोस्।",
    "settings.fonts": "फन्टहरू",
    "settings.bodyFont": "मुख्य पाठ फन्ट",
    "settings.headingFont": "शीर्षक फन्ट",
    "settings.codeFont": "कोड फन्ट",
    "settings.size": "आकार",
    "settings.language": "भाषा",
    "settings.displayLanguage": "प्रदर्शन भाषा",
    "settings.languageHint": "एप रिफ्रेस भएपछि परिवर्तनहरू लागू हुन्छन्।",
    "settings.systemDefault": "सिस्टम पूर्वनिर्धारित",
    "fonts.sansSerif": "स्यान्स-सेरिफ",
    "fonts.serif": "सेरिफ",
    "fonts.monospace": "मोनोस्पेस",

    // About
    "about.titleFull": "Esuyo Markdown बारेमा",
    "about.close": "बन्द गर्नुहोस्",
    "about.version": "संस्करण",
    "about.unknownVersion": "अज्ञात",
    "about.license": "इजाजतपत्र",
    "about.github": "GitHub भण्डार",
    "about.store": "Microsoft Store",

    // Auto-save while editing
    "settings.editor": "सम्पादक",
    "settings.autoSave": "स्वतः भण्डारण",
    "settings.autoSaveHint": "सम्पादन मोडमा नभण्डारिएका परिवर्तन भएका फाइलहरू हरेक मिनेट स्वतः भण्डारण गर्नुहोस्।",

    // Dialogs, feedback and state labels (Phase 1)
    "action.discard": "खारेज गर्नुहोस्",
    "dialog.discard.keepEditing": "सम्पादन गरिरहनुहोस्",
    "dialog.save.titleMany_other": "बन्द गर्नु अघि {count} फाइलहरूमा परिवर्तनहरू बचत गर्ने हो?",
    "dialog.discard.title": "\"{file}\" मा परिवर्तनहरू खारेज गर्ने हो?",
    "dialog.save.message": "यदि तपाईंले बचत गर्नुभएन भने, तपाईंका परिवर्तनहरू हराउनेछन्।",
    "dialog.save.titleMany_one": "बन्द गर्नु अघि {count} फाइलमा परिवर्तनहरू बचत गर्ने हो?",
    "dialog.save.titleMany_two": "बन्द गर्नु अघि {count} फाइलमा परिवर्तनहरू बचत गर्ने हो?",
    "dialog.save.titleMany_few": "बन्द गर्नु अघि {count} फाइलमा परिवर्तनहरू बचत गर्ने हो?",
    "dialog.save.titleMany_many": "बन्द गर्नु अघि {count} फाइलमा परिवर्तनहरू बचत गर्ने हो?",
    "dialog.save.title": "परिवर्तनहरू \"{file}\" मा बचत गर्ने हो?",
    "notify.error.title": "केही गडबड भयो।",
    "notify.details": "विवरणहरू",
    "dialog.recycle.message": "तपाइँ यसलाई पछि रिसायकल बिनबाट पुनर्स्थापित गर्न सक्नुहुन्छ।",
    "dialog.discard.message": "तपाईंका परिवर्तनहरू हराउनेछन्। यसलाई अन्डू गर्न सकिँदैन।",
    "dialog.save.dontSave": "बचत नगर्नुहोस्",
    "dialog.recycle.confirm": "रिसाइकल बिनमा सार्नुहोस्",
    "theme.state.dark": "गाढा विषयवस्तु",
    "notify.error.message": "तपाईंका परिवर्तनहरू अझै पनि यहाँ छन्। थप जानकारीको लागि विवरणहरू जाँच गर्नुहोस्।",
    "dialog.recycle.title": "\"{file}\" लाई रिसायकल बिनमा सार्ने हो?",
    "theme.state.system": "प्रणाली विषयवस्तु",
    "theme.state.light": "हल्का विषयवस्तु",
};
