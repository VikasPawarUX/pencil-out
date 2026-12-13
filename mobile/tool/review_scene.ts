import * as THREE from '@three';
import {SceneManager} from '@original/render/sceneManager';
import {CameraController} from '@original/render/cameraController';
import {CreatureView,cellToWorld} from '@original/render/creatureView';
import {Centerline,CREATURE} from '@original/render/creatureGeometry';
import {BoardRenderer} from '@original/render/boardRenderer';
import {RubberView,RubberBumpAnim,TapeView} from '@original/render/specialViews';
import {PencilHoleView} from '@original/render/pencilHoles';
import {WoodBlockView} from './wood_block';

const el = id => document.getElementById(id);
const canvas = el('board');
const overlay = el('overlay');
const ink = overlay.getContext('2d');
const scene = new SceneManager(canvas);
scene.scene.background=null;
const root=new THREE.Group();
root.rotation.y=.035;
scene.scene.add(root);
const camera=new CameraController().camera;
const board=new BoardRenderer();
const width=1080;
scene.renderer.setDrawingBufferSize(width,width,1);
overlay.width=overlay.height=width;
const palette=['garden','desert','lavender','snow','autumn','tropical','underwater'];
const views=new Map(), rubbers=new Map(), portals=[], tapes=[];
let trial,level,state,hearts,span,hint='',busy=false,audio;
const point=c=>cellToWorld(c.x,c.y,level.width,level.height);
const coord=s=>({x:+s[0],y:+s[1]});
const dots = c=>{
  const v=point(c);
  const p=new THREE.Vector3(v.x,.23,v.z).applyQuaternion(root.quaternion).project(camera);
  return [(p.x+1)*width/2,(1-p.y)*width/2];
};
function marker(x,y,text,fill='#694235'){
  ink.fillStyle=fill;
  ink.beginPath();
  ink.arc(x,y,19,0,Math.PI*2);
  ink.fill();
  ink.fillStyle='white';
  ink.font='bold 24px system-ui';
  ink.textAlign='center';
  ink.fillText(text,x,y+8);
}
function draw(){
  scene.render(camera);
  ink.clearRect(0,0,width,width);
  for(const r of level.bounces){
    if(busy)continue;
    const [x,y]=dots(r);
    const d=width/span*.22;
    const rise=r.orientation==='/'?-d:d;
    ink.lineCap='round';
    for(const [color,w] of [['#fffdf0',.11],['#643d32',.063]]){
      ink.strokeStyle=color;
      ink.lineWidth=width/span*w;
      ink.beginPath();
      ink.moveTo(x-d,y-rise);
      ink.lineTo(x+d,y+rise);
      ink.stroke();
    }
  }
  if(el('audit').open){
    for(const a of level.arrows)if(state.live.includes(a.id)){
      const [x,y]=dots(a.cells[0]);
      marker(x,y-22,String(a.id));
    }
  }
  if(hint && !busy){
    for(const m of state.moves[hint].members){
      const a=level.arrows[m.id];
      const start=dots(m.tip==='tail'?a.cells[0]:a.cells.at(-1));
      ink.strokeStyle='#23765b';ink.lineWidth=8;
      ink.beginPath();ink.arc(...start,width/span*.46,0,Math.PI*2);ink.stroke();
      if(!el('audit').open)continue;
      let from=start;
      for(const [i,xy] of m.path.entries()){
        const to=dots(coord(xy));
        ink.setLineDash(i===m.portal?[6,12]:[]);
        ink.strokeStyle=i===m.portal?'#9763c5':m.collision===xy?'#d53f44':'#23765b';
        ink.beginPath();ink.moveTo(...from);ink.lineTo(...to);ink.stroke();
        from=to;
      }
      ink.setLineDash([]);
    }
  }
}
function update(){
  el('hearts').textContent='♥'.repeat(hearts)+'♡'.repeat(3-hearts);
  el('status').textContent=!hearts?'Out of hearts. Restart to try again.':!state.live.length?'Well done!':level.bounces.length ? translations[el('language').value] : trial.intent;
  const info=el('info');
  const m=trial.metrics;
  info.innerHTML='<p>'+trial.intent+'</p><p>'+level.width+' × '+level.height+' · '+level.arrows.length+' pencils · Difficulty '+m.difficulty+'/100 · Quality '+m.quality+'/100</p>'+
    '<p>'+trial.mechanics.join(' · ')+' · '+(trial.solvable?'Solvable':'Unsolved')+' · '+Object.keys(trial.states).length+' states · '+trial.traps+' traps</p>'+
    '<p>'+level.arrows.flatMap(a=>a.ghostFrom!=null?['Pencil '+a.ghostFrom+' wakes '+a.id]:a.tape>a.id?['Taped '+a.id+' and '+a.tape]:[]).join(' · ')+'</p>'+
    (level.bounces.length ? '<p>Rubber routes checked for both tips and every possible first portal. Only straight, unlinked pencils can bounce.</p>' : '')+
    '<p>Planned and verified dependencies at start · + requires both · | separates tips · 1000+ means wood</p>'+
    trial.deps.map((d,i)=>i+' ← '+d).join(' &nbsp; ')+'<p>Solution from here · H = head, T = tail</p>';
  let cursor=state;
  const solution=[];
  while(cursor.hint){solution.push(cursor.hint);cursor=trial.states[cursor.moves[cursor.hint].next];}
  info.innerHTML+=solution.join(' → ')+'<p>Inspect any route · dashed lines connect portals</p>';
  for(const [k,e] of Object.entries(state.moves)){
    const b=document.createElement('button');
    b.textContent=k+' · '+(e.next?'clear':e.outcome);
    b.onclick=()=>{if(!busy){hint=k;draw();el('route').textContent=e.members.map(m=>m.id+' → '+m.path.join(' → ')+(m.reason?' · '+m.reason+' '+m.blocker:'')+(m.turns.length?' · turns at '+m.turns.map(t=>m.path[t[0]-1]).join(', '):'')+(m.portal?' · portal '+m.path[m.portal-1]+' → '+m.path[m.portal]:'')).join(' / ') || 'Dormant';}};
    info.append(b);
  }
  const route=document.createElement('p');route.id='route';info.append(route);
  draw();
}
function load(index){
  if(busy)return;
  el('choice').selectedIndex=index;
  trial=trials[index];level=trial.board;state=trial.states[trial.root];hearts=3;hint='';
  for(const v of [...views.values(),...rubbers.values(),...portals,...tapes])v.dispose();
  views.clear();rubbers.clear();portals.length=tapes.length=0;
  board.clear();root.clear();
  const {width:w,height:h}=level;
  board.build(w,h,palette[index%palette.length],level.boardMask);
  root.add(board.group);
  span=Math.max(w,h)+1.95;
  camera.left=camera.bottom=-span/2;
  camera.top=camera.right=span/2;
  camera.updateProjectionMatrix();camera.updateMatrixWorld();
  for(const a of level.arrows){
    const v=new CreatureView(a,w,h);views.set(a.id,v);root.add(v.group);
  }
  for(const a of level.arrows)if(a.tape>a.id){
    const tape=new TapeView(views.get(a.id),views.get(a.tape),w,h);
    tapes.push(tape);root.add(tape.mesh);
  }
  for(const r of [...level.woodBlocks,...level.bounces]){
    const v=r.orientation?new RubberView({...r,w:1,h:1},w,h):new WoodBlockView(r,w,h);
    rubbers.set(r.id,v);root.add(v.group);
  }
  for(const [i,hole] of level.holes.entries()){
    const v=new PencilHoleView(hole,w,h,i);portals.push(v);root.add(v.group);
  }
  el('language').hidden=!level.bounces.length;
  update();
}
function pop(){
  if(!audio)return;
  const oscillator=audio.createOscillator(),gain=audio.createGain(),now=audio.currentTime;
  oscillator.frequency.setValueAtTime(185,now);
  oscillator.frequency.exponentialRampToValueAtTime(510,now+.046);
  oscillator.frequency.exponentialRampToValueAtTime(105,now+.115);
  gain.gain.setValueAtTime(.043,now);gain.gain.exponentialRampToValueAtTime(.0001,now+.125);
  oscillator.connect(gain).connect(audio.destination);oscillator.start();oscillator.stop(now+.13);
}
const capturing=location.hash==='#capture';
function animate(seconds,frame){
  if(capturing){for(const t of [0,.5,1])frame(t);return Promise.resolve();}
  return new Promise(done=>{
    const start=performance.now();
    function tick(now){
      const t=Math.max(0,Math.min(1,(now-start)/1000/seconds));
      frame(t);draw();
      if(t<1)requestAnimationFrame(tick);else done();
    }
    requestAnimationFrame(tick);
  });
}
const vectors=[[0,-1],[1,0],[0,1],[-1,0]];
async function slide(m,success){
  const v=views.get(m.id);
  const cells=[...v.def.cells];
  const reverse=m.tip==='tail';
  if(reverse)cells.reverse();
  const old=v.line.sample;
  const faces=[[v.face,v.body.headCenterU],[v.tailFace,v.body.tailCenterU]].filter(([f])=>f).map(([face,u])=>{
    const initial=old.call(v.line,u,{});
    return {face,u,angle:Math.atan2(initial.tz,initial.tx)};
  });
  const rest=v.bodyRoot.position.y;
  const path=m.path.map(coord);
  const split=m.portal;
  const blocked=!success;
  const legs=split && (!blocked || m.freeSteps>=split)
    ? [path.slice(0,split),path.slice(split)] : [split?path.slice(0,split):path];
  let direction=m.direction;
  const impacts=[];
  for(const [legIndex,leg] of legs.entries()){
    const offset=legIndex?split:0;
    let points=cells.map(point);
    if(legIndex){
      const exit=point(leg[0]);
      const [x,z]=vectors[direction];
      points=[{x:exit.x-x*5,z:exit.z-z*5},exit];
    }
    const tail=reverse||v.def.double?CREATURE.noseExt:CREATURE.tailExt;
    const initial=new Centerline(points,tail).sHead;
    const cues=[];
    for(const [i,c] of leg.entries()){
      if(legIndex&&i===0)continue;
      points.push(point(c));
      const turn=m.turns.find(t=>t[0]===offset+i+1);
      if(turn){
        cues.push({at:new Centerline(points,tail).sHead-initial-.4,id:turn[1],direction});
        direction=turn[2];
      }
    }
    const [dx,dz]=vectors[direction];
    const last=points.at(-1);
    points.push({x:last.x+dx*6,z:last.z+dz*6});
    const line=new Centerline(points,tail);
    const base=initial-v.line.sHead;
    const portalIn=legs.length===2&&!legIndex;
    const length=portalIn?line.sHead-6-initial:line.sHead-initial-6+v.body.length+1.3;
    const distance=blocked?m.freeSteps+.12:length;
    let previous=0;
    const duration=.22+distance*.106;
    await animate(duration,t=>{
      const d=distance*(blocked?Math.sin(Math.PI*t):t*(.65+.35*t));
      for(const event of cues)if(!event.played&&d>=event.at){
        event.played=true;pop();
        impacts.push(new RubberBumpAnim(rubbers.get(event.id),...vectors[event.direction]));
      }
      for(const impact of impacts)impact.update((t-previous)*duration);
      previous=t;
      const shrink=portalIn?Math.min(1,(distance-d)/.78):legIndex?Math.min(1,d/.8):1;
      v.line.sample=(u,out)=>{
        const arc=reverse?v.body.length-u:u;
        line.sample(base+d+v.line.sHead+(arc-v.line.sHead)*shrink,out);
        if(reverse){out.tx*=-1;out.tz*=-1;}
        return out;
      };
      v.bodyRoot.scale.y=v.barrelHeight*shrink;
      v.group.visible=shrink>.03;
      v.setOffset(0);
      for(const {face,u,angle} of faces){
        const tangent=v.line.sample(u,{});
        face.rotation.y=angle-Math.atan2(tangent.tz,tangent.tx);
      }
      const lift=cues.reduce((h,c)=>Math.max(h,Math.min(1,(d-c.at+.6)*1.5,(c.at+v.body.length+.8-d)*1.5)),0);
      v.bodyRoot.position.y=rest+.24*lift;
      for(const tape of tapes)tape.update();
    });
  }
  for(const impact of impacts)impact.cancel();
  v.bodyRoot.position.y=rest;
  v.bodyRoot.scale.y=v.barrelHeight;
  for(const {face} of faces)face.rotation.y=0;
  v.line.sample=old;v.setOffset(0);
  v.group.visible=!success;
}
async function play(k){
  if(busy||!hearts||!state.moves[k])return;
  const e=state.moves[k];
  if(e.outcome==='ignored'){el('status').textContent='Free the matching pencil first.';return;}
  busy=true;hint='';el('choice').disabled=true;
  if(!capturing&&window.AudioContext){
    audio??=new AudioContext();audio.resume().catch(()=>{});
  }
  const limit=Math.min(...e.members.filter(m=>m.reason).map(m=>m.freeSteps));
  await Promise.all(e.members.map(m=>slide(e.next?m:{...m,freeSteps:limit},!!e.next)));
  if(e.next){
    state=trial.states[e.next];
    for(const tape of tapes)tape.mesh.visible=state.live.includes(tape.a.def.id);
    for(const [i,v] of portals.entries())if(!state.open.includes(i))v.setClosed(true).update(.4);
    if(e.wake.length)await animate(.35,t=>{for(const id of e.wake)views.get(id).setGhostOpacity(1-.8*(1-t)**2);});
  }else hearts--;
  busy=false;el('choice').disabled=false;update();
}
canvas.onclick=e=>{
  const rect=canvas.getBoundingClientRect();
  const x=(e.clientX-rect.left)*width/rect.width,y=(e.clientY-rect.top)*width/rect.height;
  let nearest=.55*width/span,selected;
  for(const a of level.arrows)if(state.live.includes(a.id)){
    for(const [i,c] of a.cells.entries()){
      const [cx,cy]=dots(c),dist=Math.hypot(cx-x,cy-y);
      if(dist<nearest){
        nearest=dist;
        selected=Math.min(a.id,a.tape??a.id)+(a.double&&i<(a.cells.length-1)/2?'T':'H');
      }
    }
  }
  if(selected)play(selected);
};
for(const [i,item] of trials.entries())el('choice').add(new Option((i+1)+' · '+item.title,i));
const language=document.createElement('select');language.id='language';
for(const code in translations)language.add(new Option(code.toUpperCase(),code));
el('advice').append(' ',language);
language.onchange=update;
el('choice').onchange=e=>load(+e.target.value);
el('reset').onclick=()=>load(el('choice').selectedIndex);
el('hint').onclick=()=>{if(!busy&&hearts){hint=state.hint;draw();}};
el('step').onclick=()=>play(state.hint);
el('audit').ontoggle=draw;
load(0);
if(capturing)(async()=>{
  const frames=[];
  for(let i=0;i<trials.length;i++){
    load(i);
    const shot=document.createElement('canvas');shot.width=shot.height=width;
    const ctx=shot.getContext('2d');
    ctx.fillStyle='#f9d7ae';ctx.fillRect(0,0,width,width);
    ctx.drawImage(canvas,0,0);ctx.drawImage(overlay,0,0);
    frames.push(shot.toDataURL());
    const blocked=Object.keys(state.moves).find(k=>state.moves[k].outcome==='blocked');
    if(blocked){await play(blocked);if(hearts!==2)throw Error('Heart count');}
    while(state.hint)await play(state.hint);
    if(state.live.length)throw Error('Incomplete board '+i);
  }
  document.querySelector('pre').textContent=JSON.stringify(frames);
})().catch(e=>document.querySelector('pre').textContent='ERROR: '+e.stack);
