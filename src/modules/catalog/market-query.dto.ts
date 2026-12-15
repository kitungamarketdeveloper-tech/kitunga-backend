import { ApiPropertyOptional,ApiProperty } from '@nestjs/swagger';
import { Transform,Type } from 'class-transformer';
import { IsIn,IsInt,IsOptional,IsString,IsUUID,Matches,Max,MaxLength,Min,ValidateIf } from 'class-validator';
import { UNITS } from './category.policy';
import { CURRENCIES,SEGMENTS } from '../pricing/pricing.policy';
const trim=({value}:{value:unknown})=>typeof value==='string'?value.trim():value;
export class MarketContextDto{
 @ApiPropertyOptional({enum:[...SEGMENTS],default:'B2C'}) @IsOptional() @IsIn([...SEGMENTS]) segment='B2C';
 @ApiPropertyOptional({enum:[...CURRENCIES],default:'USD'}) @IsOptional() @IsIn([...CURRENCIES]) currency='USD';
}
export class MarketQuery extends MarketContextDto{
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(10000) page=1;
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(50) limit=20;
 @ApiPropertyOptional() @IsOptional() @IsUUID() categoryId?:string;
 @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(100) search?:string;
 @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(200) origin?:string;
 @ApiPropertyOptional({enum:UNITS}) @IsOptional() @IsIn(UNITS) saleUnit?:string;
 @ApiPropertyOptional({description:'Prix initial par unité de vente, en unités monétaires minimales'}) @IsOptional() @IsString() @Matches(/^(0|[1-9][0-9]{0,15})$/) minPrice?:string;
 @ApiPropertyOptional() @IsOptional() @IsString() @Matches(/^(0|[1-9][0-9]{0,15})$/) maxPrice?:string;
 @ApiPropertyOptional({enum:['ANY','IN_STOCK','OUT_OF_STOCK'],default:'ANY'}) @IsOptional() @IsIn(['ANY','IN_STOCK','OUT_OF_STOCK']) availability='ANY';
 @ApiPropertyOptional({enum:['relevance','newest','name','price_asc','price_desc'],default:'relevance'}) @IsOptional() @IsIn(['relevance','newest','name','price_asc','price_desc']) sort='relevance';
}
export class FeaturedDto{
 @ApiProperty({nullable:true,description:'Priorité de mise en avant, null pour retirer'}) @ValidateIf((_,v)=>v!==null) @IsInt() @Min(0) @Max(10000) rank!:number|null;
}
