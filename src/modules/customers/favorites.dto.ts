import { ApiProperty,ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize,ArrayMinSize,ArrayUnique,IsArray,IsInt,IsOptional,IsUUID,Max,Min } from 'class-validator';
import { MarketContextDto } from '../catalog/market-query.dto';
export class FavoritesQuery extends MarketContextDto {
 @ApiPropertyOptional({default:1}) @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(10000) page=1;
 @ApiPropertyOptional({default:20}) @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(50) limit=20;
}
export class FavoriteStatusDto {
 @ApiProperty({type:[String]}) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ArrayUnique() @IsUUID(undefined,{each:true}) productIds!:string[];
}
