import { UNIT_DEFINITIONS,UNITS,validUnits,unitsCover,effectiveCategoryActive } from './category.policy';
import { CategoryDto,CategoryUpdateDto,ProductDto } from './catalog.dto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
describe('Category units and hierarchy',()=>{
 it('supports eight distinct stable unit codes including cageot',()=>{expect(UNITS).toHaveLength(8);expect(UNITS).toContain('CAGEOT');expect(new Set(UNIT_DEFINITIONS.map(u=>u.code)).size).toBe(8);});
 it('rejects empty, duplicate or unknown unit lists',()=>{expect(validUnits([])).toBe(false);expect(validUnits(['KG','KG'])).toBe(false);expect(validUnits(['UNKNOWN'])).toBe(false);expect(validUnits(['KG','CAGEOT'])).toBe(true);});
 it('prevents removing units in use',()=>{expect(unitsCover(['KG'],['KG','SAC'])).toBe(false);expect(unitsCover(['KG','SAC'],['KG','SAC'])).toBe(true);});
 it('makes child visibility depend on the parent without destroying child status',()=>{expect(effectiveCategoryActive({active:true,parentId:'p',parent:{active:false}})).toBe(false);expect(effectiveCategoryActive({active:true,parentId:'p',parent:{active:true}})).toBe(true);expect(effectiveCategoryActive({active:true,parentId:null})).toBe(true);});
 it('validates category creation, rejects empty unit list and negative order',async()=>{const dto={code:'FRUITS',name:'Fruits',position:10,allowedUnits:['KG','CAGEOT']};expect(await validate(plainToInstance(CategoryDto,dto))).toHaveLength(0);expect((await validate(plainToInstance(CategoryDto,{...dto,allowedUnits:[]}))).length).toBeGreaterThan(0);expect((await validate(plainToInstance(CategoryDto,{...dto,position:-1}))).length).toBeGreaterThan(0);});
 it('forbids hierarchy and code changes in category updates',async()=>{const dto={name:'Fruits',position:10,allowedUnits:['KG']};expect(await validate(plainToInstance(CategoryUpdateDto,dto))).toHaveLength(0);expect((await validate(plainToInstance(CategoryUpdateDto,{...dto,parentId:'x',code:'NEW'}),{whitelist:true,forbidNonWhitelisted:true})).length).toBeGreaterThan(0);});
 it('accepts cageot as a product stock unit',async()=>{expect(await validate(plainToInstance(ProductDto,{categoryId:'10000000-0000-4000-8000-000000000001',name:'Tomates',description:'Fraîches',origin:'Kinshasa',unit:'CAGEOT',imageIds:[]}))).toHaveLength(0);});
});
