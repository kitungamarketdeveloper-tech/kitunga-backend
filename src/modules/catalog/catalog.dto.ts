import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
export const UNITS=['KG','BOTTE','PLATEAU','CAISSE','SAC','CASIER','PIECE'] as const;
const trim=({value}:{value:unknown})=>typeof value==='string'?value.trim():value;
export class CategoryDto {
 @ApiProperty() @Matches(/^[A-Z][A-Z0-9_]{1,39}$/) code!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) name!:string;
 @ApiPropertyOptional() @IsOptional() @IsUUID() parentId?:string;
}
export class ProductDto {
 @ApiProperty() @IsUUID() categoryId!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(160) name!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(4000) description!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) origin!:string;
 @ApiProperty({enum:[...UNITS]}) @IsIn([...UNITS]) unit!:string;
 @ApiProperty({type:[String]}) @IsArray() @ArrayUnique() @ArrayMaxSize(8) @IsUUID(undefined,{each:true}) imageIds!:string[];
}
export class CatalogQuery {
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(10000) page=1;
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
 @ApiPropertyOptional() @IsOptional() @IsUUID() categoryId?:string;
 @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(100) search?:string;
 @ApiPropertyOptional({enum:['newest','name']}) @IsOptional() @IsIn(['newest','name']) sort='newest';
}
export class ActivationDto { @ApiProperty() @IsBoolean() active!:boolean; }
export class ModerationDto { @ApiProperty() @IsBoolean() blocked!:boolean; @ApiProperty() @Transform(trim) @IsString() @MinLength(5) @MaxLength(500) reason!:string; }
