/**
 * Shared debounce for directory hover media (ADR 003 / ADR 007).
 *
 * One timer across all triggers: leaving A and entering B within the window
 * must cancel the pending `video-stop` so B's `video-play` is not torn down.
 * Media is an `<img>` (GIF/JPEG), so sequencing is about events, not play() promises.
 */

export const HOVER_DEBOUNCE_MS = 80;

type Dispatch = typeof window.dispatchEvent;

let leaveTimer: ReturnType<typeof setTimeout> | undefined;

export function showVideoHover(
  src: string,
  dispatch: Dispatch = window.dispatchEvent.bind(window)
): void {
  clearTimeout(leaveTimer);
  leaveTimer = undefined;
  dispatch(new CustomEvent('video-play', { detail: { src } }));
}

export function hideVideoHover(dispatch: Dispatch = window.dispatchEvent.bind(window)): void {
  clearTimeout(leaveTimer);
  leaveTimer = setTimeout(() => {
    dispatch(new CustomEvent('video-stop'));
  }, HOVER_DEBOUNCE_MS);
}

/** Test helper — clears any pending leave timer between cases. */
export function resetVideoHoverTimers(): void {
  clearTimeout(leaveTimer);
  leaveTimer = undefined;
}
