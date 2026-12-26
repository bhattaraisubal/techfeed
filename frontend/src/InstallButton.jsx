// "Install app" in the header. Three cases:
//   - Chrome, Edge, Android: the browser offers `beforeinstallprompt`; we keep
//     the event and a click opens the browser's own install prompt.
//   - iPhone, iPad: Apple has no such prompt, so a click shows the steps.
//   - already installed, or a browser that can't install: no button.
import { useEffect, useRef, useState } from "react";

// Listening starts when this file loads, not when React mounts: the event
// fires once and may come first.
let installEvent = null;
const listeners = new Set();
function setInstallEvent(event) {
  installEvent = event;
  for (const listener of listeners) listener(event);
}
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();                      // our button instead of the browser's own banner
  setInstallEvent(event);
});
window.addEventListener("appinstalled", () => setInstallEvent(null));

const isInstalled = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
// iPads say they are Macs; a Mac has no touch screen.
const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export default function InstallButton() {
  const [event, setEvent] = useState(installEvent);
  const dialog = useRef(null);

  useEffect(() => {
    setEvent(installEvent);
    listeners.add(setEvent);
    return () => listeners.delete(setEvent);
  }, []);

  if (isInstalled() || (!event && !isApple())) return null;

  async function install() {
    if (!event) return dialog.current.showModal();
    await event.prompt();
    setInstallEvent(null);                     // each event works once; the browser sends a new one if it was dismissed
  }

  return (
    <>
      <button type="button" className="install" onClick={install}>Install<span className="wide-only"> app</span></button>
      <dialog ref={dialog} className="install-help" aria-labelledby="install-title"
              onClick={(e) => e.target === dialog.current && dialog.current.close()}>
        <div className="install-help-inner">
          <h2 id="install-title">Install Tech Feed</h2>
          <ol>
            <li>Tap <strong>Share</strong> in your browser.</li>
            <li>Choose <strong>Add to Home Screen</strong>.</li>
            <li>Tap <strong>Add</strong>.</li>
          </ol>
          {/* iOS adds another icon every time, and a page can't tell that one is already there. */}
          <p><strong>Already have Tech Feed on your Home Screen?</strong> Use that one: it updates itself. Adding it again makes a second copy.</p>
          <p>Can’t see that option? Open this page in Safari and try again.</p>
          <button type="button" className="install" onClick={() => dialog.current.close()}>Got it</button>
        </div>
      </dialog>
    </>
  );
}
