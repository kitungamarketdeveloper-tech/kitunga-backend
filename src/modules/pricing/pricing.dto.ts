import { ApiProperty,ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize,ArrayMinSize,IsArray,IsBoolean,IsIn,IsInt,IsOptional,IsString,IsUUID,Matches,Max,MaxLength,Min,MinLength,ValidateNested } from 'class-validator';
import { UNITS } from '../catalog/catalog.dto';
import { CURRENCIES,SEGMENTS,MAX_QUANTITY } from './pricing.policy';
export class PriceTierDto {
 @ApiProperty() @IsInt() @Min(1) @Max(MAX_QUANTITY) minQuantity!:number;
 @ApiProperty({example:'250'}) @IsString() @Matches(/^[1-9][0-9]{0,15}$/) unitAmount!:string;
}
export class PriceDto {
 @ApiProperty({enum:[...SEGMENTS]}) @IsIn([...SEGMENTS]) segment!:string;
 @ApiProperty({enum:[...CURRENCIES]}) @IsIn([...CURRENCIES]) currency!:string;
 @ApiProperty({enum:[...UNITS]}) @IsIn([...UNITS]) saleUnit!:string;
 @ApiProperty() @IsInt() @Min(1) @Max(MAX_QUANTITY) stockPerSale!:number;
 @ApiProperty({type:[PriceTierDto]}) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({each:true}) @Type(()=>PriceTierDto) tiers!:PriceTierDto[];
}
export class QuoteDto {
 @ApiProperty() @IsUUID() priceId!:string;
 @ApiProperty() @IsInt() @Min(1) @Max(MAX_QUANTITY) quantity!:number;
}
export class ApprovalDto {
 @ApiProperty({description:'Identifiant du dossier soumis, pour éviter une décision obsolète'}) @IsUUID() requestId!:string;
 @ApiProperty() @IsBoolean() approved!:boolean;
 @ApiProperty() @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}
export class PriceQuery {
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(10000) page=1;
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
}

export class PriceBatchDto{
 @ApiProperty({type:[PriceDto]}) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({each:true}) @Type(()=>PriceDto) prices!:PriceDto[];
}
export class QuoteBatchDto{
 @ApiProperty({type:[QuoteDto]}) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({each:true}) @Type(()=>QuoteDto) lines!:QuoteDto[];
}

export class OfferQuery{
 @ApiPropertyOptional({enum:[...SEGMENTS]}) @IsOptional() @IsIn([...SEGMENTS]) segment?:string;
 @ApiPropertyOptional({enum:[...CURRENCIES]}) @IsOptional() @IsIn([...CURRENCIES]) currency?:string;
}
