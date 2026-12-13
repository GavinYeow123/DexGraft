// Shared document list for the native bundle and signed adapter updates.
import {lstat,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {digest,plainDir,requireUpdate} from '../src/update-package.mjs';

const rootDir=fileURLToPath(new URL('../',import.meta.url));
const files=['LICENSE','THIRD_PARTY_NOTICES.md','PRIVACY.md',
  'licenses/agy-powertools-LICENSE.txt','licenses/Node-LICENSE.txt','licenses/Node-extra.txt'];

async function documents(root) {
  await plainDir(root);
  await plainDir(join(root,'licenses'));
  const result=new Map();
  for (const name of files) {
    const file=join(root,name);
    const stat=await lstat(file);
    requireUpdate(stat.isFile()&&!stat.isSymbolicLink()&&stat.nlink===1&&stat.size<=512*1024,'PATH');
    const bytes=await readFile(file);
    const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
    requireUpdate(text.trim().length>0&&!text.includes('\0'),'NOTICES');
    if (name==='LICENSE') requireUpdate(digest(text.replace(/\r\n/g,'\n'))==='909b1836ee30d8f421a8aedf6bcd0e4cfe7274824be5bf03e41d3ea77c7ac528','NOTICES');
    if (name==='THIRD_PARTY_NOTICES.md') requireUpdate(text.includes('licenses/Node-extra.txt')&&
      text.includes('licenses/agy-powertools-LICENSE.txt')&&text.includes('Copyright (c) 2024 Node.js')&&
      text.includes('licenses/Node-LICENSE.txt'),'NOTICES');
    if (name==='licenses/Node-extra.txt') {
      requireUpdate(digest(bytes)==='5a4882d3979c1351e8e26f5e3567502f81a4f0ffac4ec03838ccf48db96426a6','NOTICES');
    }
    if (name==='licenses/Node-LICENSE.txt') {
      requireUpdate(digest(bytes)==='148eacf7863ef4329224a29398623077200a27194aa075569faf4a0a85566ca5','NOTICES');
    }
    if (name==='licenses/agy-powertools-LICENSE.txt') {
      // WhiteBr1ck/agy-powertools LICENSE at v2.21.0-beta.7, with LF line endings.
      requireUpdate(digest(text.replace(/\r\n/g,'\n'))==='8531fe113026f65503a08c98e9e5e0013a0993b710d63ec97051a5e921b9e55f','NOTICES');
    }
    result.set(name,bytes);
  }
  return result;
}

export async function copyDocuments(target) {
  const docs=await documents(rootDir);
  await plainDir(target);
  await plainDir(join(target,'licenses'),true);
  for (const [name,data] of docs) await writeFile(join(target,name),data,{flag:'wx'});
}

export async function releaseDocuments(root) {
  const docs=await documents(root);
  const text=[...docs].map(([name,data])=>'===== '+name+' =====\n'+data.toString('utf8')).join('\n\n');
  // Existing clients accept only src/ code paths. Keep the texts in a signed
  // comment-only file, including when a document contains JS line separators.
  const comments='// '+text.replace(/(\r\n|[\n\r\u2028\u2029])/g,'$1// ');
  return {notice:Buffer.from(text),comments:Buffer.from(comments)};
}

if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  if (process.argv.length!==3) throw Error('Expected the new bundle directory.');
  await copyDocuments(resolve(process.argv[2]));
}
