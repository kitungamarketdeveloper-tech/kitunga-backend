import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
export const BUSINESS_TYPES=['HOTEL','RESTAURANT','CAFE','CATERING','OTHER'] as const;
export const LANGUAGES=['fr','ln','sw'] as const;
const trim=({value}:{value:unknown})=>typeof value==='string'?value.trim():value;
export class CustomerProfileDto {
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) firstName!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) lastName!:string;
 @ApiPropertyOptional({nullable:true}) @ValidateIf((_,v)=>v!==undefined&&v!==null) @Transform(trim) @IsString() @MinLength(1) @MaxLength(180) businessName?:string|null;
 @ApiPropertyOptional({enum:[...BUSINESS_TYPES],nullable:true}) @ValidateIf((_,v)=>v!==undefined&&v!==null) @IsIn([...BUSINESS_TYPES]) businessType?:typeof BUSINESS_TYPES[number]|null;
 @ApiPropertyOptional({enum:[...LANGUAGES],default:'fr'}) @ValidateIf((_,v)=>v!==undefined) @IsIn([...LANGUAGES]) language?:typeof LANGUAGES[number];
}
export class CustomerAddressDto {
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(80) label!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) commune!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(250) street!:string;
 @ApiPropertyOptional({nullable:true}) @IsOptional() @Transform(trim) @IsString() @MaxLength(250) landmark?:string|null;
 @ApiProperty() @IsNumber({allowNaN:false,allowInfinity:false}) @Min(-90) @Max(90) latitude!:number;
 @ApiProperty() @IsNumber({allowNaN:false,allowInfinity:false}) @Min(-180) @Max(180) longitude!:number;
}
export class CustomerQueryDto {
 @ApiPropertyOptional({default:1}) @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @ApiPropertyOptional({default:20}) @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
 @ApiPropertyOptional({enum:['B2C','B2B']}) @IsOptional() @IsIn(['B2C','B2B']) segment?:'B2C'|'B2B';
 @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(100) search?:string;
}
