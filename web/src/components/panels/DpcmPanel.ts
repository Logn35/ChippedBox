import {Checkbox} from "../ui/Checkbox";
import {panelRow} from "../ui/PanelRow";
import {html} from '../shell/html';
import type {SongDocument} from '../../document/SongDocument';
import {ChangeInstrumentParam,readParam} from '../../document/ChangeInstrumentParam';
import type {DpcmKey,DpcmKit} from '../../model/dpcm';
import {SampleSession,sampleName} from '../../samples/session';
import {downmix} from '../../samples/loader';
import {encodeDpcm,type DpcmResult} from '../../samples/dpcm';
import {DAC_LOAD_ENTRY} from '../../model/dpcm';
import {SliderNumberRow} from '../ui/SliderNumberRow';
import {Box} from '../ui/Box';
import {NumberBox} from '../ui/NumberBox';
import {type PopupMenuEntry} from '../ui/PopupMenu';
import {KeyDropdownRow} from "../ui/KeyDropdownRow";
import {InstrumentDropdown} from '../ui/InstrumentDropdown';
import '../../styles/dpcm.css';
const names=['C','C\u266f','D','D\u266f','E','F','F\u266f','G','G\u266f','A','A\u266f','B'];
const defaults=():DpcmKey=>({sound:{entry:0,sound:0},pitch:15,quality:15,gain:0,loop:false,start:null,trim_start:0,trim_end:null});
export class DpcmPanel {
 public readonly el=html.div({className:'cb-dpcm'});
 private octave=4;private key=48;private session:SampleSession;private unsubscribe:()=>void;
 private rows:{label:HTMLButtonElement;sample:HTMLButtonElement;warning:HTMLSpanElement;dropdown:InstrumentDropdown}[]=[];
 private octaveBox:NumberBox;private sliders:SliderNumberRow[]=[];
 public readonly sampleBox=new Box({title:'C4'});private sound=this.sampleBox.content;private counter=html.span({className:'cb-dpcm-counter'});
 private wave=html.element('canvas',{width:'176',height:'56',className:'cb-dpcm-wave'}) as HTMLCanvasElement;private preview=html.button({variant:'dpcm-preview',type:'button',className:'cb-dpcm-preview','aria-label':'Preview DPCM key'},[html.text('\u25b6')]);
 private message=html.div({className:'cb-dpcm-message'});private strip=html.div({className:'cb-dpcm-trim'});private kept=html.div({className:'cb-dpcm-kept'});
 private handles=[html.button({variant:'dpcm-trim',type:'button','aria-label':'Trim start'}),html.button({variant:'dpcm-trim',type:'button','aria-label':'Trim end'})];
 private loop=new Checkbox({ariaLabel:'Loop'}).el;private start=new Checkbox({ariaLabel:'Start level enabled'}).el;private startBox:NumberBox;
 private conversions=new WeakMap<object,Map<string,Promise<DpcmResult>>>();
 private monoCache=new WeakMap<object,Float32Array>();
 private revision=0;private signature='';private result?:DpcmResult;private disposed=false;
 constructor(private doc:SongDocument,private openSamples:()=>void){
  this.sampleBox.el.classList.add('cb-dpcm-sound');this.sampleBox.el.querySelector('legend')!.classList.add('cb-dpcm-title');
  this.session=new SampleSession(doc);this.unsubscribe=this.session.loader.subscribe(()=>this.render());
  this.octaveBox=new NumberBox({size:"compact",accent:true,min:0,max:7,value:4,ariaLabel:'DPCM octave',onCommit:v=>this.setOctave(v)});
  const prev=html.button({variant:'dpcm-octave',type:'button','aria-label':'Previous octave'},[html.text('\u25c0')]),next=html.button({variant:'dpcm-octave',type:'button','aria-label':'Next octave'},[html.text('\u25b6')]);prev.onclick=()=>this.setOctave(this.octave-1);next.onclick=()=>this.setOctave(this.octave+1);
  
  this.el.append(panelRow(html.div({className:'cb-dpcm-octave'},[html.text('Octave:'),prev,this.octaveBox.el,next])));
  for(let n=11;n>=0;n--){
   const pitch=()=>Math.min(84,this.octave*12+n);
   
   const compact=new KeyDropdownRow({keyLabel:names[n],onKeyClick:()=>{this.key=pitch();this.render();},ariaLabel:'Sample for '+names[n],accent:true,onOpen:()=>{this.key=pitch();this.render();},entries:()=>this.sampleEntries(),value:()=>{const k=this.kit()[pitch()];return k?'sample-'+k.sound.entry:'none';},label:()=>{const k=this.kit()[pitch()],entry=this.doc.song.samples.find(e=>e.id===k?.sound.entry);return entry?sampleName(entry):k?k.sound.entry===DAC_LOAD_ENTRY?'DAC level '+k.start:'Missing sample':'—';},onChange:value=>{this.key=pitch();if(value==='add-samples'){this.openSamples();return;}this.assign(value==='none'?null:Number(value.slice(7)));}});
   const dropdown=compact.dropdown,label=compact.key;label.classList.add('cb-dpcm-key');const sample=dropdown.el;sample.classList.add('cb-dpcm-sample');const warning=html.span({className:'cb-dpcm-warning'},[html.text('\u26a0')]);
   this.rows.push({label,sample,warning,dropdown});compact.el.classList.add('cb-dpcm-row');compact.el.append(warning);this.el.append(compact.el);
  }
  this.sampleBox.el.append(this.counter);this.sound.append(html.div({className:'cb-dpcm-preview-row'},[this.preview,this.wave,this.message,this.strip]));this.strip.append(this.kept,...this.handles);
  this.preview.onclick=()=>this.doc.synth.previewAddedNotes(this.doc.channel,[this.key],this.doc.getCurrentInstrument(),2);
  for(const [field,label,min,max,scale] of [['gain','Gain:',-12,12,100],['pitch','Pitch:',0,15,1],['quality','Quality:',0,15,1]] as const){let gesture:object|undefined;const row=new SliderNumberRow({accent:true,label,min,max,step:1,decimals:0,allowTypedDecimals:field==='gain',value:field==='gain'?0:15,centerTick:field==='gain',onInput:v=>{gesture??={};this.edit({[field]:Math.round(v*scale)},gesture);},onCommit:()=>{gesture=undefined;}});this.sliders.push(row);this.sound.append(panelRow(row.el));}
  this.startBox=new NumberBox({size:"compact",accent:true,min:0,max:127,value:0,ariaLabel:'Start level',onCommit:v=>this.edit({start:v})});this.loop.onchange=()=>this.edit({loop:this.loop.checked});this.start.onchange=()=>this.edit({start:this.start.checked?0:null});this.sound.append(panelRow(html.div({className:'cb-dpcm-options'},[html.span({},[html.text('Loop:')]),this.loop])),panelRow(html.div({className:'cb-dpcm-options'},[html.span({},[html.text('Start level:')]),html.div({className:'cb-dpcm-start'},[this.start,this.startBox.el])])));
  this.handles.forEach((handle,index)=>{let gesture:object|undefined;handle.onpointerdown=e=>{if(!this.current())return;gesture={};handle.setPointerCapture(e.pointerId);e.preventDefault();};handle.onpointermove=e=>{const audio=this.audio(),k=this.current();if(!gesture||!audio||!k)return;const rect=this.strip.getBoundingClientRect(),length=audio.channels[0].length,frame=Math.round(Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width))*length);this.edit(index?{trim_end:Math.max(k.trim_start+1,Math.min(length,frame))}:{trim_start:Math.min((k.trim_end??length)-1,frame)},gesture);};handle.onpointerup=handle.onpointercancel=()=>{gesture=undefined;};});
 }
 private get instrument(){return this.doc.song.channels[this.doc.channel].instruments[this.doc.getCurrentInstrument()];}
 private kit():DpcmKit{return readParam(this.instrument,'dpcm_kit') as DpcmKit??[];}
 private current(){return this.kit()[this.key]??null;}
 private audio(){const k=this.current();return k?this.session.loader.get(k.sound.entry)?.audio:undefined;}
 private setOctave(v:number){this.octave=Math.max(0,Math.min(7,v));this.key=Math.min(84,this.octave*12+this.key%12);this.render();}
 private edit(patch:Partial<DpcmKey>,gesture?:object){const k=this.current();if(!k)return;const kit=structuredClone(this.kit());kit[this.key]={...k,...patch};this.doc.record(new ChangeInstrumentParam(this.doc,this.doc.channel,this.doc.getCurrentInstrument(),'dpcm_kit',kit,gesture));this.render();}
 private assign(entry:number|null){const current=this.current(),kit=Array.from({length:85},(_,i)=>this.kit()[i]??null);kit[this.key]=entry===null?null:{...(current??defaults()),sound:{entry,sound:0}};this.doc.record(new ChangeInstrumentParam(this.doc,this.doc.channel,this.doc.getCurrentInstrument(),'dpcm_kit',kit));this.render();}
 private sampleEntries():PopupMenuEntry[]{return [{kind:'item',id:'none',label:'None'},...this.doc.song.samples.map(s=>({kind:'item' as const,id:'sample-'+s.id,label:sampleName(s)+(this.session.loader.get(s.id)?.status==='ready'?'':' \u26a0')})),{kind:'item',id:'add-samples',label:'Add samples\u2026',action:true}];}

 public render(){if(this.disposed)return;this.session.sync();this.octaveBox.setValue(this.octave);
  this.rows.forEach((r,i)=>{const pitch=this.octave*12+11-i,k=this.kit()[pitch],entry=this.doc.song.samples.find(e=>e.id===k?.sound.entry),status=entry?this.session.loader.get(entry.id)?.status:undefined;r.label.disabled=r.sample.disabled=pitch>84;r.label.classList.toggle('selected',pitch===this.key);r.label.classList.toggle('black',names[11-i].includes('\u266f'));r.dropdown.render();r.sample.classList.toggle('cb-dpcm-unassigned',!k);const audio=entry?this.session.loader.get(entry.id)?.audio:undefined;const periods=[428,380,340,320,286,254,226,214,190,160,142,128,106,85,72,54];const tooLong=k&&audio&&Math.ceil(((k.trim_end??audio.channels[0].length)-k.trim_start)/audio.rate*(1789773/periods[k.quality]))>4081*8;r.warning.hidden=!k||(status==='ready'&&!tooLong);});
  const k=this.current(),v=k??defaults(),audio=this.audio(),state=k?this.session.loader.get(k.sound.entry):undefined;this.sampleBox.setTitle(names[this.key%12]+Math.floor(this.key/12));this.sampleBox.el.classList.toggle('empty',!k);this.message.hidden=!!k&&state?.status==='ready';this.preview.hidden=this.wave.hidden=this.strip.hidden=!this.message.hidden;this.message.replaceChildren();if(!k)this.message.append(html.text('No sample'));else if(state?.status!=='ready'){const open=html.button({variant:'prompt',type:'button'},[html.text('Open Samples')]);open.onclick=this.openSamples;this.message.append(html.span({className:'cb-dpcm-warning'},[html.text('\u26a0')]),html.text(state?.status==='loading'?'Loading\u2026':state?.status?state.status[0].toUpperCase()+state.status.slice(1):'Not found'),open);}
  this.sliders.forEach((r,i)=>{r.setValue(i===0?v.gain/100:i===1?v.pitch:v.quality);r.el.querySelectorAll<HTMLInputElement>('input').forEach(e=>e.disabled=!k);r.el.inert=!k;});this.loop.checked=v.loop;this.start.checked=v.start!==null;this.loop.disabled=this.start.disabled=!k;this.startBox.el.disabled=!k||v.start===null;this.startBox.setValue(v.start??0);
  const length=audio?.channels[0].length??1;this.kept.style.left=this.handles[0].style.left=100*v.trim_start/length+'%';this.kept.style.right=100*(1-(v.trim_end??length)/length)+'%';this.handles[1].style.left=100*(v.trim_end??length)/length+'%';
  const signature=JSON.stringify([this.doc.channel,this.doc.getCurrentInstrument(),this.key,k,state?.status,state?.hash]);if(signature!==this.signature){this.signature=signature;this.result=undefined;this.counter.textContent='';const revision=++this.revision;if(k&&audio&&state?.status==='ready'){let cache=this.conversions.get(audio);if(!cache)this.conversions.set(audio,cache=new Map());const cacheKey=JSON.stringify([k,state.hash]);let conversion=cache.get(cacheKey);if(!conversion){conversion=this.doc.synth.uploadSample(k.sound.entry,0,audio).then(()=>encodeDpcm(this.doc.synth,k.sound.entry,'sound' in k.sound?k.sound.sound:0,state.hash??state.entry.hash,{trimStart:k.trim_start,trimEnd:k.trim_end??length,gainCentiDb:k.gain,quality:k.quality,startLevel:k.start??undefined,loop:k.loop}));cache.set(cacheKey,conversion);void conversion.catch(()=>cache!.delete(cacheKey));}void conversion.then(result=>{if(this.disposed||revision!==this.revision)return;this.result=result;this.counter.textContent=result.bytes.length+' / 4081 B';this.counter.classList.toggle('warning',result.truncated);this.draw();this.render();}).catch(error=>{if(revision===this.revision){this.counter.textContent='Conversion unavailable';this.counter.title=String(error);}});} }this.draw();
 }
 private draw(){const audio=this.audio(),ctx=this.wave.getContext('2d'),k=this.current();if(!ctx)return;ctx.setTransform(this.wave.width/188,0,0,this.wave.height/24,0,0);ctx.clearRect(0,0,188,24);if(!audio||!k)return;let pcm=this.monoCache.get(audio);if(!pcm){pcm=downmix(audio);this.monoCache.set(audio,pcm);}const length=pcm.length;ctx.strokeStyle=getComputedStyle(this.el).getPropertyValue('--accent');ctx.beginPath();for(let x=0;x<188;x++){const value=pcm[Math.min(length-1,Math.floor(x*length/188))];if(x)ctx.lineTo(x,12-value*10);else ctx.moveTo(x,12-value*10);}ctx.stroke();const result=this.result;if(result){ctx.strokeStyle=getComputedStyle(this.el).getPropertyValue('--accent');ctx.beginPath();let first=true;for(let x=0;x<188;x++){const frame=x*length/188;if(frame<k.trim_start||frame>result.cutFrame)continue;const bit=Math.min(result.overlay.length-1,Math.floor((frame-k.trim_start)/Math.max(1,result.cutFrame-k.trim_start)*result.overlay.length)),y=24-result.overlay[bit]/127*24;if(first){ctx.moveTo(x,y);first=false;}else ctx.lineTo(x,y);}ctx.stroke();if(result.truncated){const x=result.cutFrame/length*188;ctx.fillStyle='#000a';ctx.fillRect(x,0,188-x,24);ctx.fillStyle='#ffcc00';ctx.fillRect(x,0,1,24);}}ctx.fillStyle='#0009';ctx.fillRect(0,0,k.trim_start/length*188,24);ctx.fillRect((k.trim_end??length)/length*188,0,188,24);}
 public dispose(){this.disposed=true;this.unsubscribe();this.session.dispose();}
}

