// MIT. A song as one self-contained web page: the built player (beepbox_synth.js, engine WASM, worklet) is inlined, so the
// file plays on its own, and it links back to the editor.
import type {Song} from '../model';

const ASSETS = {'chippedbox_engine.wasm': 'application/wasm', 'chippedbox_worklet.js': 'text/javascript'} as const;
const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const escapeScript = (s: string): string => s.replace(/<\/script/gi, '<\\/script');

/** The offline build carries its assets as data URLs; elsewhere they sit next to the editor page. */
async function asset(name: string, signal?: AbortSignal): Promise<Blob> {
    const inlined = (globalThis as unknown as {__chippedboxAssets?: Record<string, string>}).__chippedboxAssets?.[name];
    const response = await fetch(inlined ?? new URL(name, document.baseURI).href, {signal});
    if (!response.ok) throw new Error('Player file missing: ' + name);
    return response.blob();
}
function dataUrl(blob: Blob, type: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(new Blob([blob], {type}));
    });
}

export async function exportSongHtml(song: Song, title: string, editorUrl: string, signal?: AbortSignal): Promise<Blob> {
    const hash = song.toBase64String(), hasSamples = song.samples.length > 0;
    const player = await (await asset('beepbox_synth.js', signal)).text();
    const assets: Record<string, string> = {};
    for (const [name, type] of Object.entries(ASSETS)) assets[name] = await dataUrl(await asset(name, signal), type);
    const page = '<!doctype html>\n<html lang="en">\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        + '<title>' + escapeHtml(title) + '</title>\n'
        + '<style>body{background:#000;color:#fff;font-family:sans-serif}a{color:#98f}</style>\n'
        + '<body>\n<button type="button">Play</button>\n'
        + '<p><a href="' + escapeHtml(editorUrl) + '">Open in ChippedBox</a></p>\n'
        + (hasSamples ? '<p>This song uses sample files that are not included in this page.</p>\n' : '')
        + '<script>globalThis.__chippedboxAssets=' + JSON.stringify(assets) + ';</script>\n'
        + '<script>' + escapeScript(player) + '</script>\n'
        + '<script>const synth=new beepbox.Synth(' + JSON.stringify(hash) + ');window.synth=synth;'
        + 'const button=document.querySelector("button");'
        + 'button.onclick=()=>{if(synth.playing)synth.pause();else synth.play();button.textContent=synth.playing?"Pause":"Play";};</script>\n'
        + '</body>\n</html>\n';
    return new Blob([page], {type: 'text/html'});
}
