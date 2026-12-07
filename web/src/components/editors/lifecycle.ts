/** Owns global input listeners and animation callbacks for one mounted widget. */
export class EditorLifecycle {
 private cleanups: (() => void)[] = [];
 private frames = new Set<number>();
 private disposed = false;
 constructor(private afterInput?: (event: Event) => void) {}
 listen(target: EventTarget, type: string, listener: EventListenerOrEventListenerObject | ((event: any) => void), options?: AddEventListenerOptions): void {
  const wrapped: EventListener = event => {
   if (typeof listener === 'function') listener(event); else listener.handleEvent(event);
   this.afterInput?.(event);
  };
  target.addEventListener(type, wrapped, options);
  this.cleanups.push(() => target.removeEventListener(type, wrapped, options));
 }
 frame(callback: FrameRequestCallback): void {
  if (this.disposed) return;
  const id = requestAnimationFrame(time => { this.frames.delete(id); callback(time); });
  this.frames.add(id);
 }
 dispose(): void {
  this.disposed = true;
  for (const cleanup of this.cleanups) cleanup();
  for (const frame of this.frames) cancelAnimationFrame(frame);
  this.cleanups = []; this.frames.clear();
 }
}
