import type { Prisma } from '@prisma/client';
export const MAX_PRODUCT_IMAGES=5;
export const PRODUCT_MIMES=['image/jpeg','image/png','image/webp'];
export const publicProductWhere:Prisma.ProductWhereInput={
 active:true,blocked:false,publishedAt:{not:null},
 farmer:{active:true,role:'FARMER',partnerProfiles:{some:{role:'FARMER',catalogEligible:true}}},
 category:{active:true,OR:[{parentId:null},{parent:{active:true}}]},
 images:{some:{media:{status:'READY',purpose:'PRODUCT',mime:{in:PRODUCT_MIMES}}}}
};
export function validGallery(ids:readonly string[]){return ids.length<=MAX_PRODUCT_IMAGES&&new Set(ids).size===ids.length;}
export function publicationState(p:{active:boolean;blocked:boolean;publishedAt:Date|null}){
 return p.blocked?'BLOCKED':p.active?'PUBLISHED':p.publishedAt?'PAUSED':'DRAFT';
}
export function galleryPublishable(images:{media:{ownerId:string;purpose:string;status:string;mime:string}}[],farmerId:string){
 return images.length>0&&images.length<=MAX_PRODUCT_IMAGES&&images.every(({media:m})=>m.ownerId===farmerId&&m.purpose==='PRODUCT'&&m.status==='READY'&&PRODUCT_MIMES.includes(m.mime));
}
