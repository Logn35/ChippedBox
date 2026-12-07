import { EngineClient } from './audio/EngineClient';
const synth = new EngineClient(decodeURIComponent(location.hash).slice(1));
Object.assign(window, {synth});
const button = document.querySelector('button')!;
button.onclick = () => { if(synth.playing) synth.pause(); else synth.play(); button.textContent = synth.playing ? 'Pause' : 'Play'; };
window.addEventListener('hashchange', () => { synth.setSong(decodeURIComponent(location.hash).slice(1)); synth.snapToStart(); });
const params = new URLSearchParams(location.search);
if (params.get('autoplay') === '1' || params.get('autoplay') === 'true') synth.play();
