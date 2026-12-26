// Keeps an open or installed app on the newest version. The service worker opens
// the app from a saved copy, so after a deploy the running page can be a version
// behind. On open, and whenever someone comes back to the app, this compares the
// running page with the server's:
//   - just opened and not touched yet: reload straight into the new version
//   - otherwise: show a bar, so a video or scroll position is never lost
import { useEffect, useState } from "react";
import { assetPaths, sameAssets } from "./lib.js";

const RELOADED_FOR = "techfeed:reloaded-for";   // sessionStorage: never auto-reload twice for one version
const TOUCHES = ["pointerdown", "keydown", "wheel", "touchstart"];

/** The hashed files this page was built with. A new build has new names. */
const running = () => [...document.querySelectorAll('script[src^="/assets/"], link[href^="/assets/"]')]
  .map((element) => element.getAttribute("src") ?? element.getAttribute("href"));

/** Ask the service worker to save the new version. True once a reload will show it. */
function saveNewVersion() {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return Promise.resolve(true);      // no saved copy in the way
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (event) => resolve(event.data === true);
    setTimeout(resolve, 20000, false);
    worker.postMessage("save-new-version", [port2]);
  });
}

/** The new version's id if there is one, saved and ready to open; else null. */
async function findUpdate() {
  try {
    const response = await fetch("/", { cache: "no-store" });
    if (!response.ok) return null;
    const latest = assetPaths(await response.text());
    if (latest.length === 0 || sameAssets(latest, running())) return null;
    return (await saveNewVersion()) ? latest.join() : null;
  } catch {
    return null;                                  // offline, or the server is asleep: try next time
  }
}

/** True the first time it's asked about a version in this window. */
function firstReloadFor(version) {
  try {
    if (sessionStorage.getItem(RELOADED_FOR) === version) return false;
    sessionStorage.setItem(RELOADED_FOR, version);
    return true;
  } catch {
    return false;                                 // can't remember: use the bar, never risk a loop
  }
}

export default function UpdateBar() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    let untouched = true;
    let checking = false;
    const touched = () => { untouched = false; };
    for (const name of TOUCHES) window.addEventListener(name, touched, { passive: true, capture: true });

    async function check() {
      if (checking || document.visibilityState !== "visible") return;
      checking = true;
      const version = await findUpdate();
      checking = false;
      if (!version) return;
      if (untouched && firstReloadFor(version)) window.location.reload();
      else setReady(true);
    }
    const onVisibility = () => {
      if (document.visibilityState === "hidden") untouched = false;   // coming back later: keep their place
      else check();
    };
    check();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      for (const name of TOUCHES) window.removeEventListener(name, touched, { capture: true });
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <div role="status">
      {ready && (
        <div className="update-bar">
          <span>New version available</span>
          <button type="button" className="install" onClick={() => window.location.reload()}>Refresh</button>
        </div>
      )}
    </div>
  );
}
