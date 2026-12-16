import { ApiProperty,ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn,IsInt,IsOptional,IsString,IsUUID,Matches,Max,MaxLength,Min,MinLength } from 'class-validator';
import { DISBURSEMENT_STATES } from './disbursement.policy';
export class WithdrawalRuleDto{
 @ApiProperty({enum:['USD','CDF']}) @IsIn(['USD','CDF']) currency!:string;
 @ApiProperty() @IsString() @Matches(/^(0|[1-9][0-9]{0,15})$/) fixedFee!:string;
 @ApiProperty() @IsString() @Matches(/^[1-9][0-9]{0,15}$/) minimum!:string;
 @ApiProperty() @IsString() @Matches(/^[1-9][0-9]{0,15}$/) maximum!:string;
 @ApiProperty() @IsString() @Matches(/^[1-9][0-9]{0,15}$/) dailyLimit!:string;
}
export class WithdrawalQuoteDto{
 @ApiProperty() @IsUUID() destinationId!:string;
 @ApiProperty({enum:['USD','CDF']}) @IsIn(['USD','CDF']) currency!:string;
 @ApiProperty({description:'Montant brut à débiter, frais inclus'}) @IsString() @Matches(/^[1-9][0-9]{0,15}$/) amountMinor!:string;
}
export class WithdrawalDto extends WithdrawalQuoteDto{
 @ApiProperty({description:'UUID utilisé aussi comme intentId du PIN financier'}) @IsUUID() requestId!:string;
 @ApiProperty() @IsUUID() ruleId!:string;
 @ApiProperty() @IsString() @Matches(/^(0|[1-9][0-9]{0,15})$/) expectedFee!:string;
 @ApiProperty({writeOnly:true}) @IsString() @MinLength(20) @MaxLength(256) authorization!:string;
}
export class RefundDto{
 @ApiProperty() @IsUUID() requestId!:string;
 @ApiProperty() @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}
export class DisbursementQuery{
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
 @ApiPropertyOptional({enum:['USD','CDF']}) @IsOptional() @IsIn(['USD','CDF']) currency?:string;
 @ApiPropertyOptional({enum:DISBURSEMENT_STATES}) @IsOptional() @IsIn(DISBURSEMENT_STATES) state?:string;
 @ApiPropertyOptional({enum:['WITHDRAWAL','REFUND']}) @IsOptional() @IsIn(['WITHDRAWAL','REFUND']) kind?:string;
}
