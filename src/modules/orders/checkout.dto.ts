import { ApiProperty,ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn,IsInt,IsOptional,IsString,IsUUID,Max,MaxLength,Min } from 'class-validator';
import { CartRevisionDto } from '../customers/cart.dto';
export class CheckoutDto extends CartRevisionDto{
 @ApiProperty() @IsUUID() addressId!:string;
 @ApiProperty({description:'UUID stable pour la même validation'}) @IsUUID() requestId!:string;
}
export class OrderQueryDto{
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
 @ApiPropertyOptional({enum:['AWAITING_DELIVERY_QUOTE','DELIVERY_QUOTED','PAYMENT_CAPTURED','PAID_ESCROW','COMPLETED','CANCELLED','EXPIRED']}) @IsOptional() @IsIn(['AWAITING_DELIVERY_QUOTE','DELIVERY_QUOTED','PAYMENT_CAPTURED','PAID_ESCROW','COMPLETED','CANCELLED','EXPIRED']) status?:string;
 @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) reference?:string;
}
