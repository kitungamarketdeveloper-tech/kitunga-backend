import { ApiProperty,ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn,IsInt,IsOptional,IsString,IsUUID,Matches,Max,Min } from 'class-validator';
import { PAYMENT_STATES } from './payment.policy';
export class PaymentStartDto{
 @ApiProperty() @IsUUID() requestId!:string;
 @ApiProperty({enum:['MPESA','ORANGE_MONEY','AIRTEL_MONEY']}) @IsIn(['MPESA','ORANGE_MONEY','AIRTEL_MONEY']) operatorCode!:string;
 @ApiProperty() @IsString() @Matches(/^\+243[1-9]\d{8}$/) payerPhone!:string;
 @ApiProperty({enum:['USD','CDF']}) @IsIn(['USD','CDF']) currency!:string;
 @ApiProperty({description:'Montant total accepté, en unités minimales'}) @IsString() @Matches(/^[1-9][0-9]{0,15}$/) expectedAmount!:string;
}
export class PaymentWebhookDto{
 @ApiProperty() @IsUUID() eventId!:string;
 @ApiProperty() @IsUUID() paymentId!:string;
 @ApiProperty() @IsInt() @Min(0) @Max(4102444800) timestamp!:number;
}
export class PaymentQuery{
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
 @ApiPropertyOptional({enum:PAYMENT_STATES}) @IsOptional() @IsIn(PAYMENT_STATES) state?:string;
 @ApiPropertyOptional({enum:['USD','CDF']}) @IsOptional() @IsIn(['USD','CDF']) currency?:string;
}
