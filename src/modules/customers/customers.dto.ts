import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { BUSINESS_TYPES } from './business.policy';
export { BUSINESS_TYPES } from './business.policy';
export const LANGUAGES=['fr','ln','sw'] as const;
const trim=({value}:{value:unknown})=>typeof value==='string'?value.trim():value;
export class CustomerProfileDto {
 @ApiPropertyOptional() @ValidateIf((_,v)=>v!==undefined) @Transform(trim) @IsString() @MinLength(1) @MaxLength(120) displayName?:string;
 @ApiPropertyOptional({nullable:true}) @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) firstName?:string|null;
 @ApiPropertyOptional({nullable:true}) @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) lastName?:string|null;
 @ApiPropertyOptional({nullable:true,description:'Adresse de contact non vérifiée, distincte des identifiants de connexion'}) @IsOptional() @Transform(({value})=>typeof value==='string'?value.trim():value) @IsEmail() @MaxLength(254) email?:string|null;
 @ApiPropertyOptional({nullable:true}) @ValidateIf((_,v)=>v!==undefined&&v!==null) @Transform(trim) @IsString() @MinLength(1) @MaxLength(180) businessName?:string|null;
 @ApiPropertyOptional({enum:[...BUSINESS_TYPES],nullable:true}) @ValidateIf((_,v)=>v!==undefined&&v!==null) @IsIn([...BUSINESS_TYPES]) businessType?:typeof BUSINESS_TYPES[number]|null;
 @ApiPropertyOptional({nullable:true}) @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(120) businessRepresentative?:string|null;
 @ApiPropertyOptional({nullable:true}) @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(250) businessAddress?:string|null;
 @ApiPropertyOptional({nullable:true}) @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(80) businessNif?:string|null;
 @ApiPropertyOptional({nullable:true}) @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(80) businessRccm?:string|null;
 @ApiPropertyOptional({enum:[...LANGUAGES],default:'fr'}) @ValidateIf((_,v)=>v!==undefined) @IsIn([...LANGUAGES]) language?:typeof LANGUAGES[number];
}
export class CustomerAddressDto {
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(80) label!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) city!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) commune!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(120) neighborhood!:string;
 @ApiProperty({description:'Avenue ou rue'}) @Transform(trim) @IsString() @MinLength(1) @MaxLength(250) street!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(50) parcelNumber!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(120) recipientName!:string;
 @ApiProperty({example:'+243812345678'}) @IsString() @Matches(/^\+243[1-9]\d{8}$/) recipientPhone!:string;
 @ApiPropertyOptional({nullable:true}) @IsOptional() @Transform(trim) @IsString() @MaxLength(500) instructions?:string|null;
 @ApiPropertyOptional({nullable:true}) @IsOptional() @Transform(trim) @IsString() @MaxLength(250) landmark?:string|null;
 @ApiPropertyOptional({nullable:true,description:'Latitude WGS84 ; fournir les deux coordonnées ou aucune'}) @IsOptional() @IsNumber({allowNaN:false,allowInfinity:false}) @Min(-90) @Max(90) latitude?:number|null;
 @ApiPropertyOptional({nullable:true}) @IsOptional() @IsNumber({allowNaN:false,allowInfinity:false}) @Min(-180) @Max(180) longitude?:number|null;
}
export class CustomerQueryDto {
 @ApiPropertyOptional({default:1}) @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @ApiPropertyOptional({default:20}) @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
 @ApiPropertyOptional({enum:['B2C','B2B']}) @IsOptional() @IsIn(['B2C','B2B']) segment?:'B2C'|'B2B';
 @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(100) search?:string;
}
