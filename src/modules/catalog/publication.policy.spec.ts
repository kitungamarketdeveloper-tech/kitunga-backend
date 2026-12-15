import { galleryPublishable,validGallery,publicationState,publicProductWhere } from './publication.policy';
import { ProductDto } from './catalog.dto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
describe('Product publication policy',()=>{
 it('allows zero through five distinct images for a draft',()=>{expect(validGallery([])).toBe(true);expect(validGallery(['a','b','c','d','e'])).toBe(true);expect(validGallery(['a','a'])).toBe(false);expect(validGallery(['a','b','c','d','e','f'])).toBe(false);});
 it('requires a gallery of ready owned product images for publication',()=>{const m={media:{ownerId:'u',purpose:'PRODUCT',status:'READY',mime:'image/webp'}};expect(galleryPublishable([m],'u')).toBe(true);expect(galleryPublishable([],'u')).toBe(false);expect(galleryPublishable([m],'x')).toBe(false);expect(galleryPublishable([{media:{...m.media,purpose:'KYC'}}],'u')).toBe(false);expect(galleryPublishable([{media:{...m.media,status:'PENDING'}}],'u')).toBe(false);});
 it('distinguishes draft, paused, published and blocked',()=>{const p={active:false,blocked:false,publishedAt:null};expect(publicationState(p)).toBe('DRAFT');expect(publicationState({...p,publishedAt:new Date()})).toBe('PAUSED');expect(publicationState({...p,active:true,publishedAt:new Date()})).toBe('PUBLISHED');expect(publicationState({...p,blocked:true})).toBe('BLOCKED');});
 it('requires active Farmer with current compliance in public query',()=>{expect(publicProductWhere.farmer).toEqual({active:true,role:'FARMER',partnerProfiles:{some:{role:'FARMER',catalogEligible:true}}});expect(publicProductWhere.publishedAt).toEqual({not:null});});
 it('rejects a gallery of six through the DTO',async()=>{const ids=Array.from({length:6},(_,i)=>'10000000-0000-4000-8000-00000000000'+i);const d={categoryId:ids[0],name:'Tomates',description:'Fraîches',origin:'Kinshasa',unit:'KG',imageIds:ids};expect((await validate(plainToInstance(ProductDto,d))).length).toBeGreaterThan(0);expect(await validate(plainToInstance(ProductDto,{...d,imageIds:ids.slice(0,5)}))).toHaveLength(0);});
});
