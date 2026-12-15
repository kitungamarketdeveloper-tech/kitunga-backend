import sharp from 'sharp';
import { BadRequestException,HttpException } from '@nestjs/common';
import { maxBytes,type Purpose } from './media.policy';
let processing=0;
export async function optimizeImage(purpose:Purpose,buffer:Buffer,mime:string){
 // Evidence is immutable; do not transcode KYC originals.
 if(purpose==='KYC')return {buffer,mime};
 if(processing>=2)throw new HttpException('Traitement image saturé, réessayez',429);
 processing++;
 try{
  const image=sharp(buffer,{limitInputPixels:24000000,failOn:'warning'});
  const meta=await image.metadata();
  if(!meta.width||!meta.height||(meta.pages??1)>1)throw new Error('Invalid image');
  const logo=purpose==='OPERATOR_LOGO'||purpose==='CATEGORY';
  const size=logo?768:purpose==='PROFILE'?1024:purpose==='BANNER'?1920:1600;
  const output=await image.rotate().resize({width:size,height:size,fit:'inside',withoutEnlargement:true}).webp({lossless:logo,quality:88,alphaQuality:100,effort:4}).toBuffer();
  if(output.length>maxBytes(purpose))throw new Error('Image too large');
  return {buffer:output,mime:'image/webp'};
 }catch{throw new BadRequestException('Image invalide ou trop volumineuse après optimisation');}finally{processing--;}
}
