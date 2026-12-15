import { ApiProperty,ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean,IsIn,IsInt,IsOptional,IsString,IsUUID,Matches,Max,MaxLength,Min,MinLength,ValidateIf } from 'class-validator';
import { OPERATORS,type OperatorCode } from './payout.policy';
const trim=({value}:{value:unknown})=>typeof value==='string'?value.trim():value;
export class PayoutRequestDto{
 @ApiProperty({enum:[...OPERATORS]}) @IsIn([...OPERATORS]) operatorCode!:OperatorCode;
 @ApiProperty() @IsString() @Matches(/^\+243[1-9]\d{8}$/) phone!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(2) @MaxLength(180) holderName!:string;
 @ApiProperty({writeOnly:true}) @IsString() @MinLength(8) @MaxLength(128) password!:string;
}
export class PayoutConfirmDto{
 @ApiProperty() @IsUUID() challengeId!:string;
 @ApiProperty({writeOnly:true}) @IsString() @Matches(/^\d{4}$/) otp!:string;
 @ApiProperty({writeOnly:true}) @IsString() @MinLength(8) @MaxLength(128) password!:string;
}
export class DestinationReviewDto{
 @ApiProperty({enum:['VERIFIED','REJECTED','REVOKED']}) @IsIn(['VERIFIED','REJECTED','REVOKED']) decision!:'VERIFIED'|'REJECTED'|'REVOKED';
 @ApiProperty() @Transform(trim) @IsString() @MinLength(10) @MaxLength(500) reason!:string;
 @ApiPropertyOptional({description:'Vérification manuelle du titulaire réellement effectuée'}) @ValidateIf((o,v)=>o.decision==='VERIFIED'||v!==undefined) @IsBoolean() holderVerified?:boolean;
}
export class OperatorDto{
 @ApiPropertyOptional({nullable:true}) @IsOptional() @IsUUID() logoId?:string|null;
 @ApiPropertyOptional() @ValidateIf((_,v)=>v!==undefined) @IsBoolean() active?:boolean;
 @ApiPropertyOptional() @ValidateIf((_,v)=>v!==undefined) @IsInt() @Min(0) @Max(1000) position?:number;
}
