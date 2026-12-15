import { IsIn,IsString,IsUUID,Matches,MaxLength,MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import type { FinancialPurpose } from './financial-pin.policy';
export class FinancialRequestDto{
 @ApiProperty({enum:['SETUP','RECOVERY']}) @IsIn(['SETUP','RECOVERY']) purpose!:FinancialPurpose;
 @ApiProperty({writeOnly:true}) @IsString() @MinLength(8) @MaxLength(128) password!:string;
}
export class FinancialConfirmDto extends FinancialRequestDto{
 @ApiProperty({writeOnly:true}) @IsString() @Matches(/^\d{4}$/) otp!:string;
 @ApiProperty({writeOnly:true}) @IsString() @Matches(/^\d{4}$/) newPin!:string;
}
export class FinancialChangeDto{
 @ApiProperty({writeOnly:true}) @IsString() @MinLength(8) @MaxLength(128) password!:string;
 @ApiProperty({writeOnly:true}) @IsString() @Matches(/^\d{4}$/) currentPin!:string;
 @ApiProperty({writeOnly:true}) @IsString() @Matches(/^\d{4}$/) newPin!:string;
}
export class FinancialAuthorizeDto{
 @ApiProperty({writeOnly:true}) @IsString() @Matches(/^\d{4}$/) pin!:string;
 @ApiProperty() @IsUUID() intentId!:string;
 @ApiProperty() @IsUUID() destinationId!:string;
 @ApiProperty({example:'5000',description:'Montant en unités mineures (centièmes USD/CDF), chaîne entière positive'}) @IsString() @Matches(/^[1-9]\d{0,15}$/) amountMinor!:string;
 @ApiProperty({enum:['USD','CDF']}) @IsIn(['USD','CDF']) currency!:'USD'|'CDF';
}
