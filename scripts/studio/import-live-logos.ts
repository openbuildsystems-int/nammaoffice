import './env';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import {query,pool} from '../../lib/studio/db';
import {dataDir} from '../../lib/studio/config';
import {saveEntry,entryAction} from '../../lib/studio/entries';
import {entryDataSchema} from '../../lib/studio/validation';
import type {Actor} from '../../lib/studio/access';
if(process.env.BETTER_AUTH_URL!=='https://nammaoffice.com')throw Error('Production import only');
const [admin]=await query<Actor>('SELECT id,name,email,role FROM "user" WHERE email=$1 AND role=\'super_admin\' AND disabled=false',['uitpraveen@gmail.com']);
if(!admin)throw Error('Missing production super admin');
const logos=JSON.parse(await fs.readFile('lib/data/clients.json','utf8')) as {id:string;name:string;logo:string;w:number;h:number}[];
if(logos.length!==36)throw Error('Live manifest expected 36 logos');
for(const [order,logo] of logos.entries()){
 const digest=createHash('sha256').update('production-logo:'+logo.id).digest('hex');
 const id=`${digest.slice(0,8)}-${digest.slice(8,12)}-4${digest.slice(13,16)}-a${digest.slice(17,20)}-${digest.slice(20,32)}`;
 const [exists]=await query('SELECT id FROM studio_entries WHERE id=$1',[id]);if(exists)continue;
 const bytes=await fs.readFile(path.join('public',logo.logo));
 const meta=await sharp(bytes).metadata();if(meta.width!==logo.w||meta.height!==logo.h)throw Error('Manifest dimensions differ: '+logo.id);
 const dir=path.join(dataDir(),'media',id);await fs.mkdir(dir,{recursive:true,mode:0o700});
 for(const name of ['original.bin','display.webp'])await fs.writeFile(path.join(dir,name),bytes,{mode:0o600});
 const thumb=await sharp(bytes).resize({width:320,height:180,fit:'inside',withoutEnlargement:true}).webp({quality:90}).toBuffer({resolveWithObject:true});
 await fs.writeFile(path.join(dir,'thumb.webp'),thumb.data,{mode:0o600});
 await query("INSERT INTO studio_media(id,owner_id,filename,mime,bytes,sha256,purpose,status,variants,options) VALUES($1,$2,$3,'image/webp',$4,$5,'logo','ready',$6,$7) ON CONFLICT DO NOTHING",[id,admin.id,path.basename(logo.logo),bytes.length,createHash('sha256').update(bytes).digest('hex'),JSON.stringify({display:{width:logo.w,height:logo.h,bytes:bytes.length},thumb:{width:thumb.info.width,height:thumb.info.height,bytes:thumb.info.size}}),JSON.stringify({padding:0,trim:false})]);
 const entry=await saveEntry(admin,{id,kind:'logo',version:0,data:entryDataSchema.parse({name:logo.name,alt:logo.name,mediaId:id,order})});await entryAction(admin,id,entry.version,'publish');
}
console.log('Imported 36 live logos with byte-identical display images.');await pool.end();process.exit(0);
