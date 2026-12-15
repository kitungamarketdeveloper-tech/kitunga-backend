import { IsString,Matches,MaxLength,MinLength,IsOptional,IsUUID } from 'class-validator';
import { ApiProperty,ApiPropertyOptional } from '@nestjs/swagger';
export class RequestPhoneChangeDto {
 @ApiProperty({example:'+243812345678'}) @IsString() @Matches(/^\+243[1-9]\d{8}$/) newPhone!:string;
 @ApiProperty({writeOnly:true}) @IsString() @MinLength(4) @MaxLength(128) currentSecret!:string;
}
export class ConfirmPhoneChangeDto extends RequestPhoneChangeDto {
 @ApiProperty() @IsUUID() changeId!:string;
 @ApiProperty({writeOnly:true}) @IsString() @Matches(/^\d{4}$/) oldCode!:string;
 @ApiProperty({writeOnly:true}) @IsString() @Matches(/^\d{4}$/) newCode!:string;
}
export class ChangeCredentialDto {
 @ApiProperty({writeOnly:true}) @IsString() @MinLength(4) @MaxLength(128) currentSecret!:string;
 @ApiProperty({writeOnly:true}) @IsString() @MinLength(4) @MaxLength(128) newSecret!:string;
 @ApiPropertyOptional({writeOnly:true,description:'TOTP obligatoire uniquement pour ADMIN'}) @IsOptional() @IsString() @Matches(/^\d{6}$/) mfaCode?:string;
}
