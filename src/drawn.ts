/** Resolves once the first day is on the screen, or after a few seconds. What can wait at the start (the calendars, the widgets) waits for this, so
 *  that the day itself has the phone to itself. */
export const dayDrawn = (max = 5000) => new Promise<void>((done) => {
  const from = performance.now();
  const look = () => { if (document.querySelector('.strip, .page section, .lock') || performance.now() - from > max) setTimeout(done, 250); else setTimeout(look, 50); };
  look();
});
