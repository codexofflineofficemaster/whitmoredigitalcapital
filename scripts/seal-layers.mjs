// Writes the line groups that build-seal.py needs. Usage: node scripts/seal-layers.mjs LAYERS
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const S=1800,svg=fs.readFileSync('public/icons/rosette.svg','utf8').replace(/<style>.*?<\/style>/,'');
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'}),p=await b.newPage({viewport:{width:S,height:S}});
const css=['.r1','.r2','.r3','.r1','.seal'];
for(let i=0;i<5;i++){await p.setContent(`<body style="margin:0;background:#000">${svg.replace('<svg ','<svg style="width:100vw;height:100vh;display:block" ')}`);
await p.evaluate(i=>{const g=[...document.querySelectorAll('g')];document.querySelector('.disc').remove();g.forEach((e,k)=>{if(k!==i)e.remove();else{e.style.stroke='#fff';e.style.strokeWidth=i===4?3.4:[1.15,1.1,1.2,1.3][i];e.style.opacity=1;}});},i);
await p.screenshot({path:`${process.argv[2]}/l${i}.png`});}
await b.close();
