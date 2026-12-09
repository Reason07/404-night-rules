/** Wait only for the declared background, never for an entire video download. */
export async function waitForPlayableBackdrop(root, signal, onDiagnostic) {
    const media = root.querySelectorAll('[data-media="backdrop"] img, [data-media="backdrop"] video');
    await Promise.all([...media].map((element) => {
        // An empty media placeholder has nothing to load.
        if (!element.getAttribute("src") &&
            !element.querySelector("source[src]") &&
            !element.getAttribute("srcset"))
            return;
        return new Promise((resolve) => {
            const view = root.ownerDocument.defaultView;
            const image = element.tagName === "IMG" ? element : undefined;
            const video = image ? undefined : element;
            let settled = false;
            const events = ["load", "loadeddata", "canplay", "seeked"];
            const finish = () => {
                if (settled)
                    return;
                settled = true;
                view.clearTimeout(timer);
                for (const event of events)
                    element.removeEventListener(event, check);
                element.removeEventListener("error", finish);
                signal.removeEventListener("abort", finish);
                resolve();
            };
            const check = () => {
                // The host is still hidden here. A loaded image can be painted when
                // the surface is shown, even if the browser defers explicit decoding.
                if (image?.complete || (video &&
                    (video.error || (video.readyState >= 2 && !video.seeking)))) {
                    finish();
                }
            };
            // A missing/broken asset must not hold navigation indefinitely.
            const timer = view.setTimeout(() => {
                finish();
                onDiagnostic("The Scene background did not become ready within 5 seconds. Showing the Scene anyway.");
            }, 5_000);
            for (const event of events)
                element.addEventListener(event, check);
            element.addEventListener("error", finish, { once: true });
            signal.addEventListener("abort", finish, { once: true });
            if (signal.aborted)
                finish();
            else
                check();
        });
    }));
    signal.throwIfAborted();
}
