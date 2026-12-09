/**
 * The story runtime a web story project carries under `story/`. The
 * project's `index.html` loads it; it reads `graph.json`, plays the Scenes
 * from their own files, and keeps saves, slots, settings, and what the player
 * has seen in the browser's storage.
 *
 * The page understands a few query parameters: `scene` starts at a Scene
 * instead of the Start; `policy=report` previews a Scene for the editor,
 * reporting Exits instead of following them and saving nothing;
 * `new-game=1` forgets the saved game first, `forget-seen=1` what the player
 * has seen, and `save=none` keeps this session's games and settings in memory
 * only, `silent=1` plays no music or sounds (for thumbnails); and
 * `playtest=1` exposes `window.__PLAYTEST_BRIDGE__` for game_use.
 *
 * Editor tools find the runtime as `window.__STORY_RUNTIME__`.
 */
import { MemoryPlayablePreferencesStore, MemoryPlayableSaveStore, MemoryPlayableSeenStore, MemoryPlayableSlotStore, NodeRuntime, } from "../shared/playable-runtime.js";
import { DocumentPlayableAudio } from "../shared/playable-audio.js";
import { DocumentPlayableSurfaceHost } from "../shared/playable-page-host.js";
/** Events the page dispatches on `window` for editor tools. */
export const STORY_READY_EVENT = "story:ready";
export const STORY_CHANGE_EVENT = "story:change";
export const STORY_ERROR_EVENT = "story:error";
void start().catch((cause) => {
    console.error(cause);
    window.dispatchEvent(new CustomEvent(STORY_ERROR_EVENT, { detail: { fatal: true, message: errorMessage(cause) } }));
    document.body.textContent = errorMessage(cause);
});
async function start() {
    const base = new URL("./", document.baseURI);
    const params = new URLSearchParams(location.search);
    const response = await fetch(new URL("graph.json", base));
    if (!response.ok)
        throw new Error(`The story's graph.json could not be loaded (${response.status}).`);
    const graphText = await response.text();
    const graph = JSON.parse(graphText);
    const preview = params.get("policy") === "report";
    // A preview, or a Playtest from a chosen Scene, saves nothing, so it never touches the player's games.
    const transient = preview || params.get("save") === "none";
    const scene = params.get("scene") ?? undefined;
    const assetUrls = Object.fromEntries(Object.entries(graph.assets)
        .filter(([, asset]) => asset.source.kind === "workspace")
        .map(([id, asset]) => [id, new URL(asset.source.path, base).href]));
    // Saves follow the story, not its address, which can change with every upload.
    const storyId = document.querySelector('meta[name="story-id"]')?.content;
    const key = `story:${storyId || base.pathname}`;
    if (params.get("new-game") === "1")
        forget(key);
    if (params.get("forget-seen") === "1")
        forget(`${key}:seen`);
    const audio = params.get("silent") === "1" ? undefined : new DocumentPlayableAudio(document);
    // Each Scene plays from its own files; the page loads them as they are.
    const host = new DocumentPlayableSurfaceHost(document, { base }, audio && ((root) => audio.watchNode(root)), (message) => window.dispatchEvent(new CustomEvent(STORY_ERROR_EVENT, { detail: { message } })));
    fitStage(graph.viewport);
    const runtime = new NodeRuntime({
        graph,
        graphSignature: signature(graphText),
        surfaceHost: host,
        saveStore: transient ? new MemoryPlayableSaveStore() : stored(key),
        slotStore: transient ? new MemoryPlayableSlotStore() : stored(`${key}:slots`),
        seenStore: transient ? new MemoryPlayableSeenStore() : stored(`${key}:seen`),
        preferencesStore: transient ? new MemoryPlayablePreferencesStore() : stored(`${key}:preferences`),
        ...(audio ? { audio } : {}),
        assetUrls,
        ...(preview ? { policy: "report" } : {}),
        ...(scene ? { startNodeId: scene } : {}),
        onChange: () => window.dispatchEvent(new Event(STORY_CHANGE_EVENT)),
        onError: (error) => window.dispatchEvent(new CustomEvent(STORY_ERROR_EVENT, { detail: { message: errorMessage(error) } })),
    });
    window.__STORY_RUNTIME__ = { runtime, host, graph };
    if (params.get("playtest") === "1") {
        window.__PLAYTEST_BRIDGE__ = {
            snapshot: () => runtime.snapshot(),
            reset: () => {
                forget(key);
                location.reload();
            },
        };
    }
    // Errors thrown from Scene event handlers never pass through a Runtime call.
    window.addEventListener("error", (event) => runtime.recordError(event.error ?? event.message));
    window.addEventListener("unhandledrejection", (event) => runtime.recordError(event.reason));
    window.dispatchEvent(new Event(STORY_READY_EVENT));
    await runtime.start();
}
/**
 * A store kept in localStorage under one key; one that cannot be read starts
 * over. Where the browser keeps no storage, reading finds nothing and saving
 * fails, which the Runtime reports without stopping the game.
 */
function stored(key) {
    return {
        load: async () => {
            try {
                const value = localStorage.getItem(key);
                return value === null ? undefined : JSON.parse(value);
            }
            catch {
                return undefined;
            }
        },
        save: async (value) => {
            localStorage.setItem(key, JSON.stringify(value));
        },
    };
}
/** The stage keeps the project's viewport and scales to fit the window, as the player does. */
function fitStage(viewport) {
    const stage = document.querySelector("[data-playable-sandbox]");
    document.body.style.background = "#000";
    Object.assign(stage.style, {
        position: "absolute",
        left: "50%",
        top: "50%",
        width: `${viewport.width}px`,
        height: `${viewport.height}px`,
        transformOrigin: "center",
    });
    const fit = () => {
        const scale = Math.min(innerWidth / viewport.width, innerHeight / viewport.height);
        stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
    };
    fit();
    addEventListener("resize", fit);
}
function forget(key) {
    try {
        localStorage.removeItem(key);
    }
    catch {
        // No storage, nothing to forget.
    }
}
/**
 * Tells one graph.json from another, so a save made with another graph is
 * not continued. FNV-1a, which needs nothing a plain http page lacks.
 */
function signature(text) {
    let hash = 0xcbf29ce484222325n;
    for (let index = 0; index < text.length; index += 1) {
        hash ^= BigInt(text.charCodeAt(index));
        hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
    }
    return hash.toString(16).padStart(16, "0");
}
function errorMessage(value) {
    return value instanceof Error ? value.message : String(value);
}
