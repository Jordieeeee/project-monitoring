import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, rm, lstat, realpath, open, readdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { configuredStorageRoot } from './runtime.mjs';
const run = promisify(execFile);
/** Extractive, never generative: only source text is quoted, not inferred claims. */
export function describeExtractedText(raw) {
  const text = raw.replace(/[\u0000-\u0008\u000B\u000E-\u001F]/g, '').trim();
  if (text.replace(/[^\p{L}]/gu,'').length < 35) return null;
  const candidates = text.split(/\n+|(?<=[.!?])\s+/).map(line => line.replace(/\s+/g,' ').trim()).filter(line => line.length >= 15 && line.length <= 450 && /[\p{L}]{3}/u.test(line));
  if (!candidates.length) return null;
  const selected=[candidates[0]];
  const important=/\b(project|contract|agreement|purpose|scope|report|proposal|total|amount|budget|completion|location|works|supply|installation|payment|date|period|inspection)\b/i;
  for (const line of candidates.slice(1).filter(line=>important.test(line))) if (!selected.includes(line) && selected.length<3) selected.push(line);
  for (const line of candidates.slice(1)) if (!selected.includes(line) && selected.length<3) selected.push(line);
  // Quoted excerpts prevent presenting selected fragments as a complete interpretation.
  return selected.map((line,i) => `${i === 0 ? 'Extracted content: ' : ''}“${line.replace(/[.!?]+$/, '').replace(/[“”]/g,'"')}”.`).join(' ');
}
/** Shown when this backend cannot bound the extraction tools; manual descriptions still work. */
export const UNSUPPORTED_PLATFORM_ERROR='Automatic descriptions are not available on this server operating system. Add a manual description.';
export async function extractDescription(bytes, mimeType, platform=process.platform) {
  // The extractor's CPU/file/memory bounds are POSIX rlimits; Windows has none, so
  // uploaded content is never handed to PDF/OCR tools there (see extract-document.py).
  if (platform==='win32') return { description:null, source:null, error:UNSUPPORTED_PLATFORM_ERROR };
  const python=process.env.DOCUMENT_PYTHON;
  if (!python || !path.isAbsolute(python)) throw new Error('Local Python extractor is not configured.');
  const root=await realpath(configuredStorageRoot());
  const work=path.join(root,'Processing');
  const { mkdir }=await import('node:fs/promises');
  await mkdir(work,{mode:0o700}).catch(error=>{if(error.code!=='EEXIST') throw error;});
  const info=await lstat(work);
  if(!info.isDirectory() || info.isSymbolicLink() || (process.platform!=='win32' && (info.mode&0o077)) || await realpath(work)!==work) throw new Error('Unsafe processing directory.');
  // A process killed during OCR can leave private scratch copies. Reap only our
  // own real directories older than one hour (jobs have a 100-second limit).
  for (const name of (await readdir(work)).slice(0,100)) {
    if (!/^description-[A-Za-z0-9]+$/.test(name)) continue;
    const stale=path.join(work,name);const entry=await lstat(stale).catch(()=>null);
    if(entry?.isDirectory() && !entry.isSymbolicLink() && entry.mtimeMs<Date.now()-3600000 && await realpath(stale)===stale) await rm(stale,{recursive:true,force:true});
  }
  const directory=await mkdtemp(path.join(work,'description-'));
  try {
    const extension=({ 'application/pdf':'.pdf','image/png':'.png','image/jpeg':'.jpg','image/webp':'.webp' })[mimeType] ?? '.zip';
    const filename=path.join(directory,'input'+extension);
    await writeFile(filename,bytes,{mode:0o600,flag:'wx'});
    const { stdout }=await run(python,[path.resolve('scripts/extract-document.py'),filename,mimeType],{timeout:100000,maxBuffer:256000,windowsHide:true,env:{
      PATH:process.env.PATH ?? '', LANG:process.env.LANG ?? 'en_US.UTF-8',
      DOCUMENT_PDFTOTEXT:process.env.DOCUMENT_PDFTOTEXT, DOCUMENT_PDFTOPPM:process.env.DOCUMENT_PDFTOPPM,
      DOCUMENT_TESSERACT:process.env.DOCUMENT_TESSERACT,
      ...(process.env.TESSDATA_PREFIX ? {TESSDATA_PREFIX:process.env.TESSDATA_PREFIX} : {}),
    }});
    const result=JSON.parse(stdout);
    const description=describeExtractedText(result.text || '');
    // The extractor's own error strings are fixed, path-free sentences written for the UI.
    return { description, source:result.source || 'Local text extraction', error: description ? null : (typeof result.error==='string' && result.error ? result.error : 'No reliable text description could be extracted. Add a manual description.') };
  } finally { await rm(directory,{recursive:true,force:true}); }
}
/** CLI reader enforces the same private root, key, no-follow and checksum rules as web delivery. */
export async function loadDescriptionBytes(version) {
  const configured=configuredStorageRoot(); const root=await realpath(configured); const info=await lstat(configured);
  if(!info.isDirectory() || info.isSymbolicLink() || (process.platform!=='win32' && (info.mode&0o077)) || root===process.cwd() || root.startsWith(process.cwd()+path.sep)) throw new Error('Unsafe storage root');
  const key=version.storageKey;
  if(typeof key!=='string' || key.length>=600 || key.includes('\\') || key.includes(':') || path.isAbsolute(key) || !key.split('/').every(segment=>/^[A-Za-z0-9_-]+(?:\.[a-z0-9]+)?$/.test(segment))) throw new Error('Unsafe storage reference');
  let parent=root;
  for(const segment of key.split('/').slice(0,-1)) {parent=path.join(parent,segment); const entry=await lstat(parent); if(!entry.isDirectory() || entry.isSymbolicLink() || await realpath(parent)!==parent) throw new Error('Unsafe storage parent');}
  if(!Number.isSafeInteger(version.fileSize) || version.fileSize<1 || version.fileSize>20*1024*1024 || !version.sha256) throw new Error('Invalid content identity');
  const handle=await open(path.join(root,key),constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try { const info=await handle.stat(); if(!info.isFile() || info.size!==version.fileSize) throw new Error('Content unavailable'); const bytes=await handle.readFile(); if(createHash('sha256').update(bytes).digest('hex')!==version.sha256) throw new Error('Integrity failure'); return bytes; }
  finally {await handle.close();}
}
/** Durable per-version queue with atomic claim, stale lease recovery and manual-edit protection. */
export async function processDescriptionQueue(db, { limit=1, loadBytes=loadDescriptionBytes, extract=extractDescription }={}) {
  let processed=0;
  for(let i=0;i<limit;i++) {
    const token=randomUUID();
    const rows=await db.$queryRaw`UPDATE document_versions SET "descriptionState"='PROCESSING', "descriptionJobToken"=${token}, "descriptionStartedAt"=NOW() WHERE id=(SELECT v.id FROM document_versions v JOIN documents d ON d.id=v."documentId" WHERE v.state='READY' AND v.backend='LOCAL' AND d."deletedAt" IS NULL AND (v."descriptionState"='PENDING' OR (v."descriptionState"='PROCESSING' AND v."descriptionStartedAt" < NOW()-INTERVAL '5 minutes')) ORDER BY v."uploadedAt",v.id FOR UPDATE OF v SKIP LOCKED LIMIT 1) RETURNING *, (SELECT "orgId" FROM users WHERE id=document_versions."uploadedById") AS "uploaderOrgId"`;
    if(!rows.length) break;
    const version=rows[0]; let result;
    try { result=await extract(await loadBytes(version),version.mimeType); }
    catch {result={description:null,source:null,error:'Local extraction is unavailable. Add a manual description or retry after backend setup.'};}
    await db.$transaction(async tx=>{
      const changed=await tx.documentVersion.updateMany({where:{id:version.id,state:'READY',descriptionState:'PROCESSING',descriptionJobToken:token},data:{description:result.description ?? version.description,descriptionState:result.description?'GENERATED':'UNAVAILABLE',descriptionSource:result.source,descriptionError:result.error,descriptionUpdatedAt:new Date(),descriptionJobToken:null,descriptionStartedAt:null,descriptionRevision:{increment:1}}});
      if(changed.count) await tx.activityLog.create({data:{userId:version.uploadedById,orgId:version.uploaderOrgId,entityType:'Document',entityId:version.documentId,action:result.description?'DOCUMENT_DESCRIPTION_GENERATED':'DOCUMENT_DESCRIPTION_UNAVAILABLE',details:{versionId:version.id,source:result.source,actor:'LOCAL_EXTRACTOR'}}});
    });
    processed++;
  }
  return processed;
}
