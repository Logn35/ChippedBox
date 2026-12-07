import type { SongDocument } from '../../document/SongDocument';
/** Preserve the legacy visibility/first-gesture autoplay policy, with owned listeners. */
export function installAutoplay(doc: SongDocument, update: () => void): () => void {
 const mobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|android|ipad|playbook|silk/i.test(navigator.userAgent);
 const gestures = ['click', 'keydown', 'touchend'];
 let disposed = false;
 const timers = new Set<number>();
 const later = (callback: () => void, ms = 0) => { const id = window.setTimeout(() => { timers.delete(id); if (!disposed) callback(); }, ms); timers.add(id); };
 const startOnFirstGesture = () => {
  for (const event of gestures) window.removeEventListener(event, startOnFirstGesture, true);
  later(() => { if (!doc.synth.playing) { doc.synth.play(); update(); } });
 };
 const autoplay = () => {
  if (document.hidden) return;
  doc.synth.play(); update(); window.removeEventListener('visibilitychange', autoplay);
  later(() => {
   if (!doc.synth.playing || !doc.synth.audioSuspended) return;
   doc.synth.pause(); update();
   for (const event of gestures) window.addEventListener(event, startOnFirstGesture, true);
  }, 250);
 };
 if (!mobile && doc.autoPlay) {
  if (document.hidden) window.addEventListener('visibilitychange', autoplay); else autoplay();
 }
 return () => {
  disposed = true; window.removeEventListener('visibilitychange', autoplay);
  for (const event of gestures) window.removeEventListener(event, startOnFirstGesture, true);
  for (const timer of timers) clearTimeout(timer);
 };
}
