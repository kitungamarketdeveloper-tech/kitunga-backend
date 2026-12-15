import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength, Matches } from 'class-validator';
import { MAX_STOCK } from './inventory.policy';
export class AdjustStockDto {
 @ApiProperty({description:'Variation signée en unités de vente entières'}) @IsInt() @Min(-MAX_STOCK) @Max(MAX_STOCK) delta!:number;
 @ApiProperty() @IsString() @MinLength(5) @MaxLength(500) @Matches(/\S/) reason!:string;
}
export class ThresholdDto { @ApiProperty() @IsInt() @Min(0) @Max(MAX_STOCK) lowThreshold!:number; }
export class InventoryQuery {
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(10000) page=1;
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
}
