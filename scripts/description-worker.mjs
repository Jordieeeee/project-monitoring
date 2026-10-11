import { config } from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { processDescriptionQueue } from '../lib/server/documents/description-processing.mjs';
config({path:'.env.local',quiet:true});
const db=new PrismaClient({adapter:new PrismaPg({connectionString:process.env.DATABASE_URL})});
const watch=process.argv.includes('--watch');
let stopped=false;
process.on('SIGINT',()=>{stopped=true;});process.on('SIGTERM',()=>{stopped=true;});
try {
  do { const count=await processDescriptionQueue(db,{limit:watch?1:20}); if(!watch) console.log(`Processed ${count} description jobs.`); if(watch && !count && !stopped) await new Promise(resolve=>setTimeout(resolve,5000)); } while(watch && !stopped);
} catch { console.error('Description worker failed. Check database, migration and local extraction configuration.'); process.exitCode=1; }
finally {await db.$disconnect();}
