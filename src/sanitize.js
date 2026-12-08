// Documents are untrusted: they may come from anyone, and code running in this
// page can read and write files. HTML made from a document goes through here
// before it is put into the live page. The content security policy in
// tauri.conf.json is the second line of defence.

import DOMPurify from "dompurify";

const OPTIONS = {
    // A <style> would restyle the app itself, a form could send the window
    // elsewhere, and image maps are links the click handling does not see.
    FORBID_TAGS: ["style", "form", "map", "area"],
    FORBID_ATTR: ["xlink:href"],
};

const purifier = DOMPurify(window);

// DOMPurify drops ids that are also names of document properties, which would
// break links to headings such as "Title", "Images" or "Links". A heading id
// cannot shadow anything, so keep it.
purifier.addHook("uponSanitizeAttribute", (node, data) => {
    if (data.attrName === "id" && /^H[1-6]$/.test(node.nodeName)) data.forceKeepAttr = true;
});

export const sanitizeHtml = (html) => purifier.sanitize(html, OPTIONS);
