import { NextRequest, NextResponse } from "next/server";
import { and, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { places } from "@/db/schema";
import { collectOsmPlaces } from "@/lib/collect-osm-places";
import type { PreferenceLevel } from "@/lib/preferences";
export const runtime = "nodejs"; export const maxDuration = 60;
const point=z.object({latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180)});
const schema=z.object({days:z.array(z.object({dayNumber:z.number().int().positive(),end:point,isFinalDay:z.boolean()})).min(1).max(30),preferences:z.record(z.string(),z.enum(["strong","prefer","neutral","avoid","exclude"])),radiusMiles:z.number().min(5).max(100).default(45),includePaid:z.boolean().default(false)});
function miles(a:{latitude:number;longitude:number},b:{latitude:number;longitude:number}){const r=(n:number)=>n*Math.PI/180,dy=r(b.latitude-a.latitude),dx=r(b.longitude-a.longitude),h=Math.sin(dy/2)**2+Math.cos(r(a.latitude))*Math.cos(r(b.latitude))*Math.sin(dx/2)**2;return 3958.8*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));}
const weights:Record<PreferenceLevel,number>={strong:5,prefer:3,neutral:0,avoid:-5,exclude:-100};
export async function POST(request:NextRequest){
const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:"Invalid overnight-candidate request."},{status:400});
try{const input=parsed.data,db=getDb(),collection=await collectOsmPlaces(db,input.days,input.radiusMiles,input.includePaid);
const results=await Promise.all(input.days.map(async(day)=>{if(day.isFinalDay)return{dayNumber:day.dayNumber,candidates:[]};
const dy=input.radiusMiles/69,dx=input.radiusMiles/Math.max(20,69*Math.cos(day.end.latitude*Math.PI/180));
const rows=await db.select().from(places).where(and(gte(places.latitude,day.end.latitude-dy),lte(places.latitude,day.end.latitude+dy),gte(places.longitude,day.end.longitude-dx),lte(places.longitude,day.end.longitude+dx))).limit(1500);
const candidates=rows.flatMap((place)=>{const payload=place.sourcePayload as Record<string,unknown>;if(payload.source!=="openstreetmap")return[];const tags=(payload.tags??{}) as Record<string,string>,camp=tags.tourism==="camp_site"||tags.tourism==="caravan_site";if(camp&&!input.includePaid&&tags.fee!=="no")return[];const distance=miles(day.end,{latitude:place.latitude,longitude:place.longitude});if(distance>input.radiusMiles)return[];const normalizedType=["gym-parking","retail-parking","restaurant-parking"].includes(place.normalizedType)?"business-parking":place.normalizedType;const level=input.preferences[normalizedType]??"neutral";if(level==="exclude")return[];const sourceUrl=typeof payload.sourceUrl==="string"?payload.sourceUrl:"https://www.openstreetmap.org/";return[{guid:place.guid,name:place.name,category:place.category,normalizedType,latitude:place.latitude,longitude:place.longitude,country:place.country,verifiedAt:null,amenities:place.amenities,openStatus:place.openStatus,overnightPermission:place.overnightPermission,distanceMiles:Math.round(distance*10)/10,preference:level,score:Math.round((weights[level]+Math.max(0,5-distance/10))*100)/100,cost:tags.fee==="no"?"Free (OSM tag)":tags.fee==="yes"?"Fee required":null,sourceUrl}];}).sort((a,b)=>b.score-a.score||a.distanceMiles-b.distanceMiles).slice(0,20);return{dayNumber:day.dayNumber,candidates};}));
return NextResponse.json({days:results,collection,radiusMiles:input.radiusMiles});
}catch(error){return NextResponse.json({error:"Could not search nearby overnight places.",detail:error instanceof Error?error.message:"Database error"},{status:503});}}