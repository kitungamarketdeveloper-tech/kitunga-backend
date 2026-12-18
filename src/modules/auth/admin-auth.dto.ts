import { IsEmail,IsString,Matches,MinLength,MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { normalizeEmail } from './admin-auth.policy';
const trim=({value}:{value:unknown})=>typeof value==='string'?value.trim():value;
export class AdminEmailDto {
 @ApiProperty() @Transform(({value})=>typeof value==='string'?normalizeEmail(value):value) @IsEmail() @MaxLength(254) email!:string;
}
export class AdminCodeDto extends AdminEmailDto {
 @ApiProperty({writeOnly:true}) @IsString() @Matches(/^\d{6}$/) code!:string;
}
export class AdminTicketDto extends AdminEmailDto {
 @ApiProperty({writeOnly:true}) @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) ticket!:string;
}
export class AdminPasswordDto extends AdminEmailDto {
 @ApiProperty({minLength:12,maxLength:128,writeOnly:true}) @IsString() @MinLength(12) @MaxLength(128) password!:string;
}
export class AdminResetDto extends AdminTicketDto {
 @ApiProperty({minLength:12,maxLength:128,writeOnly:true}) @IsString() @MinLength(12) @MaxLength(128) password!:string;
}
export class AdminActivationDto extends AdminResetDto {
 @ApiProperty({writeOnly:true}) @IsString() @Matches(/^\d{6}$/) code!:string;
}
export class AdminMfaDto extends AdminTicketDto {
 @ApiProperty({writeOnly:true}) @IsString() @Matches(/^\d{6}$/) code!:string;
}
export class AdminMfaRecoveryDto extends AdminPasswordDto {
 @ApiProperty({writeOnly:true,example:'A1B2-C3D4'}) @Transform(({value})=>typeof value==='string'?value.trim().toUpperCase():value) @IsString() @Matches(/^[A-F0-9]{4}-[A-F0-9]{4}$/) code!:string;
}
export class ProvisionAdminDto extends AdminEmailDto {
 @ApiProperty() @Matches(/^\+243[1-9]\d{8}$/) phone!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) firstName!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) lastName!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}
