// AddProgressCallbacks / AddProgressTracker は js-sdk-core にある（React・Vue と共通）。
// 要素から使う AddProgress だけがここにある。
import {
  AddProgressTracker,
  subscribeOverlaysAdded,
  type AddProgressCallbacks,
  type TileActivity,
} from '@mapconductor/js-sdk-core';

export type { AddProgressCallbacks };

/**
 * The element-side `useAddProgress`: the tracker, plus the subscriptions it
 * needs while the callbacks are set and the element is on a map.
 */
export class AddProgress {
  private readonly tracker: AddProgressTracker;
  private unsubscribeAdded: (() => void) | null = null;
  private unsubscribeActivity: (() => void) | null = null;
  private activity: TileActivity | null = null;

  constructor(private readonly callbacks: () => AddProgressCallbacks) {
    this.tracker = new AddProgressTracker(callbacks);
  }

  private get wanted(): boolean {
    const { onAddStart, onAddProgress, onAddEnd } = this.callbacks();
    return onAddStart != null || onAddProgress != null || onAddEnd != null;
  }

  /** Call when the callbacks or the map's tile activity may have changed. */
  refresh(activity: TileActivity | null): void {
    const wanted = this.wanted;
    if (wanted && !this.unsubscribeAdded) {
      this.unsubscribeAdded = subscribeOverlaysAdded((states) => this.tracker.arrived(states));
    } else if (!wanted && this.unsubscribeAdded) {
      this.unsubscribeAdded();
      this.unsubscribeAdded = null;
    }
    const next = wanted ? activity : null;
    if (next === this.activity) return;
    this.unsubscribeActivity?.();
    this.unsubscribeActivity = null;
    if (this.activity) this.tracker.drawingChanged(false);
    this.activity = next;
    if (next) {
      this.tracker.drawingChanged(next.active);
      this.unsubscribeActivity = next.subscribe((busy) => this.tracker.drawingChanged(busy));
    }
  }

  track(added: readonly { id: string }[], removedIds: readonly string[], size: number): void {
    if (this.wanted) this.tracker.track(added, removedIds, size);
  }

  dispose(): void {
    this.refresh(null);
    this.unsubscribeAdded?.();
    this.unsubscribeAdded = null;
    this.tracker.dispose();
  }
}
