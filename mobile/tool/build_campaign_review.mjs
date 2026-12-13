// Builds design/campaign/play.html: every campaign level playable in the
// browser with the web game's renderer and the Flutter engine compiled to
// JavaScript (tool/campaign/review_engine.dart), plus a screenshot of each
// level after a full hint-driven playthrough in headless Chrome
// (design/campaign/screens/N.png). Uses the review scene from the pilot.
//
//   node tool/build_campaign_review.mjs [path to the web game] [--no-capture]
import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readExport} from './chrome_export.mjs';
const web=resolve(process.argv.slice(2).find(a=>!a.startsWith('--'))??'../web');
const dir=resolve('design/campaign');
const tmp=await mkdtemp('/tmp/pencil-campaign-review-');
const read=name=>readFile(name,'utf8');
const base64=async name=>(await readFile(name)).toString('base64');
try {
  execFileSync('dart',['compile','js','-O2','-o',join(tmp,'engine.js'),'tool/campaign/review_engine.dart'],{stdio:'inherit'});
  const engine=await read(join(tmp,'engine.js'));
  const {rolldown}=await import(pathToFileURL(join(web,'node_modules/rolldown/dist/index.mjs')));
  for(const name of ['review_scene','wood_block']){
    const source=await read('tool/'+name+'.ts');
    await writeFile(join(tmp,name+'.ts'),source.replaceAll('@original/',web+'/src/').replaceAll('@three',web+'/node_modules/three/build/three.module.js'));
  }
  const bundle=await rolldown({input:join(tmp,'review_scene.ts')});
  const {output:[{code}]}=await bundle.generate({format:'iife',minify:true});
  await bundle.close();
  const levels=JSON.parse(await read(join(dir,'curatedLevels.json')));
  const analysis=JSON.parse(await read(join(dir,'campaign.json')));
  const trials=levels.map((board,i)=>{
    const a=analysis[i];
    const parts=Object.entries(a.difficultyParts).map(([k,v])=>k+' '+Math.round(v*100)).join(', ');
    return {
      board,
      title:(a.mechanics.length?a.mechanics.join(' + '):'basic'),
      intent:board.idea+'. Archetypes: '+a.archetypes.join(', ')+'. Difficulty parts: '+parts+'.',
      mechanics:a.mechanics,
      metrics:{difficulty:Math.round(a.difficulty),quality:Math.round(a.quality)},
      deps:a.deps,signature:a.graph,solution:a.solution,
      solvable:true,traps:0,root:'',
    };
  });
  const dataset='(()=>{const t='+JSON.stringify(trials)+';for(const x of t){const level=JSON.stringify(x.board);'+
    'x.states=new Proxy({},{get:(c,k)=>typeof k!=="string"?undefined:(c[k]??=JSON.parse(pencilState(level,k)))});}return t;})()';
  const html=(await read('tool/review.html'))
    .replace('<title>Pencil Out! · Puzzle workshop</title>','<title>Pencil Out! · Campaign v8 review</title>')
    .replace('FONTDATA',()=>'')
    .replace('url(data:font/otf;base64,)',()=>'')
    .replace('DESKDATA',await base64('assets/original/campaign/desk-0-portrait.png'))
    .replace('<script>const trials=',()=>'<script>'+engine.replaceAll('</script','<\\/script')+'</script><script>const trials=')
    .replace('DATASET',()=>dataset)
    .replace('TRANSLATIONS',await read('design/review/tutorials.json'))
    .replace('BUNDLE',()=>code.replaceAll('</script','<\\/script'));
  await writeFile(join(dir,'play.html'),html);
  if(!process.argv.includes('--no-capture')){
    const capture=join(tmp,'capture.html');
    await writeFile(capture,html.replace("<script>const trials=","<script>location.hash='capture';window.onerror=m=>document.querySelector('pre').textContent='ERROR: '+m;</script><script>const trials="));
    const out=await readExport(process.env.PENCIL_OUT_CHROME??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',tmp,capture,['--enable-gpu','--use-angle=metal']);
    if(out.startsWith('ERROR'))throw Error(out);
    const images=JSON.parse(out);
    await mkdir(join(dir,'screens'),{recursive:true});
    for(const [i,png] of images.entries())await writeFile(join(dir,'screens',String(i+1)+'.png'),Buffer.from(png.split(',')[1],'base64'));
    console.log('captured',images.length,'levels, each played to the end through the hints');
  }
}finally{await rm(tmp,{recursive:true,force:true,maxRetries:3});}
