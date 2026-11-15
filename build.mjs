import {cp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';

const publicFiles = ['index.html','style.css','app.js','auth.js','views.js','data.js','finance.js','ocr.js','demo.js',
  'xlsx.js','sw.js','manifest.webmanifest','icons','ocr-assets'];

await rm('dist',{recursive:true,force:true});
await mkdir('dist/client',{recursive:true});
await mkdir('dist/server');
for (const file of publicFiles) await cp(file,'dist/client/'+file,{recursive:true});
for (const file of ['index.js','http.js','password.js','apple.js']) await cp('server/'+file,'dist/server/'+file);

const workerConfig = {
  name:'cash-keeper', main:'index.js', compatibility_date:'2026-08-05',
  assets:{directory:'../client',binding:'ASSETS'}, d1_databases:[
    {binding:'DB',database_name:'cash-keeper-accounts',database_id:'00000000-0000-4000-8000-000000000000',migrations_dir:'../../drizzle'}
  ]
};
await writeFile('dist/server/wrangler.json',JSON.stringify(workerConfig,null,2)+'\n');

// Include hosting metadata when building from a configured Sites checkout.
const hosting = await readFile('.openai/hosting.json').catch(error=>{
  if (error.code !== 'ENOENT') throw error;
});
if (hosting) {
  await mkdir('dist/.openai');
  await writeFile('dist/.openai/hosting.json',hosting);
}
