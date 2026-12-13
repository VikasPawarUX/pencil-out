import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readExport} from './chrome_export.mjs';
const web=resolve(process.argv[2]??'../web');
const dir=resolve('design/review');
const tmp=await mkdtemp('/tmp/pencil-review-');
const read=name=>readFile(name,'utf8');
const base64=async name=>(await readFile(name)).toString('base64');
try {
  const {rolldown}=await import(pathToFileURL(join(web,'node_modules/rolldown/dist/index.mjs')));
  for(const name of ['review_scene','wood_block']){
    const source=await read('tool/'+name+'.ts');
    await writeFile(join(tmp,name+'.ts'),source.replaceAll('@original/',web+'/src/').replaceAll('@three',web+'/node_modules/three/build/three.module.js'));
  }
  const bundle=await rolldown({input:join(tmp,'review_scene.ts')});
  const {output:[{code}]}=await bundle.generate({format:'iife',minify:true});
  await bundle.close();
  const html=(await read('tool/review.html'))
    .replace('FONTDATA',await base64('assets/original/Pally-Bold.otf'))
    .replace('DESKDATA',await base64('assets/original/campaign/desk-0-portrait.png'))
    .replace('DATASET',await read(join(dir,'experiments.json')))
    .replace('TRANSLATIONS',await read(join(dir,'tutorials.json')))
    .replace('BUNDLE',()=>code.replaceAll('</script','<\\/script'));
  await writeFile(join(dir,'play.html'),html);
  const capture=join(tmp,'capture.html');
  await writeFile(capture,html.replace("<script>const trials=","<script>location.hash='capture';</script><script>const trials=").replace('<script>const trials=',"<script>window.onerror=m=>document.querySelector('pre').textContent='ERROR: '+m;</script><script>const trials="));
  const images=JSON.parse(await readExport(process.env.PENCIL_OUT_CHROME??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',tmp,capture,['--enable-gpu','--use-angle=metal']));
  await mkdir(join(dir,'screens'),{recursive:true});
  for(const [i,png] of images.entries())await writeFile(join(dir,'screens',String(i+1)+'.png'),Buffer.from(png.split(',')[1],'base64'));
}finally{await rm(tmp,{recursive:true,force:true,maxRetries:3});}
