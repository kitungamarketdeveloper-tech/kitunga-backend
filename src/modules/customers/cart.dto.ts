import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt,IsUUID,Max,Min } from 'class-validator';
import { MarketContextDto } from '../catalog/market-query.dto';
import { MAX_QUANTITY } from '../pricing/pricing.policy';
export class CartRevisionDto extends MarketContextDto {
 @ApiProperty({description:'Révision lue depuis le serveur (0 si panier inexistant)'}) @Type(()=>Number) @IsInt() @Min(0) @Max(MAX_QUANTITY) expectedRevision!:number;
}
export class CartLineDto extends CartRevisionDto {
 @ApiProperty() @IsUUID() priceId!:string;
 @ApiProperty({description:'Quantité absolue de conditionnements (pas un incrément)'}) @IsInt() @Min(1) @Max(MAX_QUANTITY) quantity!:number;
}
