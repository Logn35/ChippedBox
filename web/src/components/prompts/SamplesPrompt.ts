import {html} from '../shell/html';
import type {Prompt} from './Prompt';
import type {SongDocument} from '../../document/SongDocument';
import {ChangeAddSample, ChangeUpdateSample, ChangeRemoveSample} from '../../document/samples';
import {normalizeSampleLink} from '../../samples/loader';
import {SampleSession, sampleName} from '../../samples/session';
import {Divider, PopupMenu, IconButton} from '../ui';

const {div, button, input, span} = html;
function action(label: string, run: () => void, variant: 'prompt' | 'sample-row' = 'prompt'): HTMLButtonElement {
    const el = button({variant,type:'button'}, [document.createTextNode(label)]);el.addEventListener('click', run);return el;
}
export class SamplesPrompt implements Prompt {
    public readonly container = div({className:'prompt cb-samples', role:'dialog', 'aria-modal':'true', 'aria-label':'Samples'});
    private readonly paste = input({type:'text', placeholder:'Paste one or more sample links', className:'cb-samples__paste-input', 'aria-label':'Sample links'});
    private readonly error = div({className:'cb-samples__error', role:'alert'});
    private readonly rows = div({className:'cb-samples__rows', role:'listbox', 'aria-label':'Samples'});
    private readonly detail = div({className:'cb-samples__detail'});
    private readonly count = span({className:'cb-samples__count'});
    private readonly add = action('Add', () => {void this.addLinks();});
    private selected?: number;
    private menu?: PopupMenu;
    private unsubscribe: () => void;
    private alive = true;
    private adding = false;
    private warning?: HTMLDivElement;
    public constructor(private doc: SongDocument, private session: SampleSession, private close: () => void) {
        const heading = div({className:'cb-samples__heading'}, [span({}, [document.createTextNode('Samples')]), new IconButton({variant:'close',icon:'close',ariaLabel:'Close Samples',onClick:close}).el]);
        this.container.append(heading, this.count, div({className:'cb-samples__paste'}, [this.paste, this.add]), this.error, this.rows, new Divider().el, this.detail, div({className:'cb-samples__footer'},[action('\u2713   Okay',close)]));
        this.container.addEventListener('keydown', this.key);
        this.container.addEventListener('keyup', e => e.stopPropagation());
        this.unsubscribe = session.loader.subscribe(() => this.render());
        doc.notifier.watch(this.render);
        this.paste.autofocus=true;this.render();
    }
    public dismiss = (): void => this.close();
    private key = (e: KeyboardEvent): void => {
        e.stopPropagation();
        if (e.key === 'Escape') {
            e.preventDefault();
            if (this.warning) {this.warning.remove();this.warning=undefined;this.paste.focus();}
            else if (e.target instanceof HTMLInputElement && e.target.dataset.sampleUrl && e.target.value !== e.target.dataset.sampleUrl) {e.target.value=e.target.dataset.sampleUrl; e.target.dispatchEvent(new Event('input'));}
            else this.close();
        }

    };
    private async addLinks(): Promise<void> {
        if (this.adding) return;this.adding=true;this.add.disabled=true;this.error.textContent='';const bad:string[]=[];
        const song=this.doc.song;
        const links=this.paste.value.trim().split(/\s+/).filter(Boolean);
        try {for (const url of links) {
            if (this.doc.song.samples.length >= 64) {bad.push(url);this.error.textContent='The sample bank is full (64 / 64).';continue;}
            const link=normalizeSampleLink(url);
            if (!link.url) {bad.push(url);this.invalid(link.reason);continue;}
            let id=0;while(this.doc.song.samples.some(e=>e.id===id))id++;
            const audition=await this.session.loader.audition(id,link.url);
            if (!this.alive || this.doc.song!==song) return;
            // Retain download failures in the bank so the user can retry them.
            this.doc.record(new ChangeAddSample(this.doc,audition.entry));this.selected=id;this.session.sync();this.render();
        }} finally {this.paste.value=bad.join('\n');this.adding=false;this.render();}
    }
    private invalid(reason?: string): void {this.error.replaceChildren(span({className:'cb-sample-warning'},[document.createTextNode('!')]),document.createTextNode('Invalid link.'+(reason?' '+reason:'')));}
    private remove(id:number): void {
        const entry=this.doc.song.samples.find(e=>e.id===id);if(!entry)return;
        const inUse=this.doc.song.channels.some(c=>c.instruments.some(i=>[i.state,...i.stash.values()].some(s=>{
            const kit=s.params.dpcm_kit as ({sound?:{entry:number}}|null)[]|undefined;return kit?.some(k=>k?.sound?.entry===id);
        })));
        const remove=()=>{this.session.stop();this.doc.record(new ChangeRemoveSample(this.doc,id));this.session.sync();this.warning?.remove();this.warning=undefined;this.render();};
        if(!inUse){remove();return;}
        this.warning=div({className:'cb-samples__warning',role:'alertdialog','aria-modal':'true','aria-label':`Remove ${sampleName(entry)}?`},[
            div({className:'cb-samples__warning-title'},[document.createTextNode(`Remove ${sampleName(entry)}?`)]),
            div({},[document.createTextNode('This sample is in use. Are you sure you want to remove it?')]),
            div({className:'cb-samples__warning-actions'},[action('Cancel',()=>{this.warning?.remove();this.warning=undefined;this.paste.focus();}),action('Remove',remove)])
        ]);const dialog=div({className:'cb-samples__warning-dialog'},Array.from(this.warning.childNodes));this.warning.append(dialog);this.container.append(this.warning);this.warning.querySelector('button')?.focus();
    }
    private render = (): void => {
        if(!this.alive)return;
        const entries=this.doc.song.samples;
        if(!entries.some(e=>e.id===this.selected))this.selected=entries[0]?.id;
        this.count.textContent=`${entries.length} / 64`;this.add.disabled=this.adding || entries.length>=64;
        const scroll=this.rows.scrollTop;this.rows.replaceChildren();
        this.container.classList.toggle('cb-samples--empty',!entries.length);
        for(const entry of entries){
            const state=this.session.loader.get(entry.id), status=state?.status??'loading';
            const failed=!['ready','loading'].includes(status);
            const row=div({className:'cb-samples__row'+(entry.id===this.selected?' is-selected':''),role:'option','aria-selected':String(entry.id===this.selected),'data-sample-id':String(entry.id),tabIndex:0});
            const preview=new IconButton({variant:'sample-preview',icon:'play',ariaLabel:`Preview ${sampleName(entry)}`,onClick:()=>{void this.session.preview(entry.id);}}).el;preview.setAttribute('aria-label',`Preview ${sampleName(entry)}`);preview.disabled=!state?.audio;
            const name=span({className:'cb-samples__name'},[document.createTextNode(sampleName(entry))]);name.title=entry.url;
            const seconds=state?.audio ? state.audio.channels[0].length/state.audio.rate : undefined;
            const duration=span({},[document.createTextNode(seconds===undefined?'\u2014':seconds.toFixed(2)+' s')]);
            const bytes=span({},[document.createTextNode(state?.bytes===undefined?'\u2014':state.bytes<1024?state.bytes+' B':(state.bytes/1024).toFixed(1)+' KB')]);
            const label=span({className:failed||!entry.url?'cb-samples__problem':''},[document.createTextNode(!entry.url?'No link':status==='loading'?'Loading\u2026':status==='invalid link'?'Invalid link.':status[0].toUpperCase()+status.slice(1))]);label.title=state?.reason??'';
            const retry=action('Retry',()=>{void this.session.loader.retry(entry.id);},'prompt');retry.classList.add('cb-samples__retry');retry.hidden=!failed;
            const more=action('\u22ef',()=>{this.menu?.close();this.menu=new PopupMenu({entries:[{kind:'item',id:'copySample',label:'Copy link',onSelect:()=>{void navigator.clipboard.writeText(entry.url);}},{kind:'item',id:'removeSample',label:'Remove',onSelect:()=>this.remove(entry.id)}]});this.menu.openAt(more);},'sample-row');more.setAttribute('aria-label',`More actions for ${sampleName(entry)}`);
            row.append(preview,name,duration,bytes,label,retry,more);
            row.addEventListener('click',e=>{if((e.target as HTMLElement).closest('button'))return;this.selected=entry.id;this.render();});
            row.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target===row){this.selected=entry.id;this.render();}});
            this.rows.append(row);
        }
        this.rows.scrollTop=scroll;this.renderDetail();
    };
    private renderDetail(): void {
        // Preserve a link being edited while other downloads finish.
        const old=this.detail.querySelector('input');const dirty=old&&old.value!==old.dataset.sampleUrl&&Number(old.dataset.id)===this.selected;
        const draft=dirty?old.value:undefined;const focused=document.activeElement===old;const start=old?.selectionStart;
        this.detail.replaceChildren();
        const entry=this.doc.song.samples.find(e=>e.id===this.selected);
        if(!entry){this.detail.append(div({className:'cb-samples__empty'},[
            div({className:'cb-samples__empty-title'},[document.createTextNode('No samples yet')]),
            div({},[document.createTextNode('Upload your sample to a file host, then paste its direct link above.')]),
            div({},[document.createTextNode('Suggestions: File Garden, GitHub Pages, archive.org')]),
            div({},[document.createTextNode('A direct link ends in the file name, such as kick.wav.')])
        ]));return;}
        const state=this.session.loader.get(entry.id);
        this.detail.append(div({className:'cb-samples__detail-name'},[document.createTextNode(sampleName(entry))]));
        const canvas=document.createElement('canvas');canvas.className='cb-samples__waveform';canvas.width=1000;canvas.height=100;canvas.setAttribute('aria-label','Sample waveform');
        this.detail.append(canvas);const ctx=canvas.getContext('2d'), pcm=state?.audio?.channels[0];
        if(ctx&&pcm){ctx.strokeStyle=getComputedStyle(canvas).color;ctx.beginPath();for(let x=0;x<canvas.width;x++){const from=Math.floor(x*pcm.length/canvas.width),to=Math.max(from+1,Math.floor((x+1)*pcm.length/canvas.width));let lo=0,hi=0;for(let i=from;i<to;i++){lo=Math.min(lo,pcm[i]??0);hi=Math.max(hi,pcm[i]??0);}ctx.moveTo(x,50-lo*45);ctx.lineTo(x,50-hi*45);}ctx.stroke();}
        const link=input({type:'text',className:'cb-samples__url-input','aria-label':'Selected sample link',value:draft??entry.url});link.dataset.sampleUrl=entry.url;link.dataset.id=String(entry.id);
        const update=action('Update',()=>{const fixed=normalizeSampleLink(link.value);if(!fixed.url){this.invalid(fixed.reason);return;}this.doc.record(new ChangeUpdateSample(this.doc,entry.id,{url:fixed.url,hash:entry.hash}));this.session.sync();this.render();});
        update.disabled=link.value===entry.url;link.addEventListener('input',()=>{update.disabled=link.value===entry.url;});
        this.detail.append(div({className:'cb-samples__link'},[link,update,action('Copy',()=>{void navigator.clipboard.writeText(entry.url);})]));
        if(state?.status==='changed')this.detail.append(action('Keep new',()=>{const replacement=this.session.loader.keepNew(entry.id);this.doc.record(new ChangeUpdateSample(this.doc,entry.id,replacement));this.session.sync();this.render();}));
        if(focused){link.focus();link.setSelectionRange(start??0,start??0);}
    }
    public cleanUp(): void {this.alive=false;this.unsubscribe();this.doc.notifier.unwatch(this.render);this.menu?.close();this.session.stop();}
}
