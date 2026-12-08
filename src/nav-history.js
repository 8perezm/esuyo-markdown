// Back and Forward. A place is `{ path, scroll, loose }`: the document, how far
// down it, and whether it was opened without its folder.

const LIMIT = 50;

export function createNavHistory({ current, go, changed }) {
    const back = [];
    const forward = [];
    let moving = false;
    const same = (a, b) => a.path === b.path && Math.abs(a.scroll - b.scroll) < 0.005;

    /** Call before leaving a place any way other than Back or Forward. */
    function record(place) {
        if (moving || !place) return;
        if (!back.length || !same(back.at(-1), place)) back.push(place);
        if (back.length > LIMIT) back.shift();
        forward.length = 0;
        changed();
    }

    async function step(from, to) {
        if (moving) return;
        moving = true;
        try {
            const here = current();
            while (from.length) {
                const place = from.pop();
                if (here && same(place, here)) continue;
                // `go` is false for a document that no longer exists.
                if (await go(place)) {
                    if (here) to.push(here);
                    break;
                }
            }
        } finally {
            moving = false;
            changed();
        }
    }

    return {
        record,
        back: () => step(back, forward),
        forward: () => step(forward, back),
        canGoBack: () => back.length > 0,
        canGoForward: () => forward.length > 0,
        rename(from, to) {
            for (const place of [...back, ...forward]) if (place.path === from) place.path = to;
        },
        clear() {
            back.length = 0;
            forward.length = 0;
            changed();
        },
    };
}
