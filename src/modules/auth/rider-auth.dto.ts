import { IsString, Matches, MinLength, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { PhoneDto } from './auth.dto';
const trim=({value}:{value:unknown})=>typeof value==='string'?value.trim():value;
export class RiderPasswordDto extends PhoneDto {
 @ApiProperty({minLength:8,maxLength:128,writeOnly:true}) @IsString() @MinLength(8) @MaxLength(128) password!:string;
}
export class RiderTicketDto extends RiderPasswordDto {
 @ApiProperty({writeOnly:true}) @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) ticket!:string;
}
export class ProvisionRiderDto extends PhoneDto {
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) firstName!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) lastName!:string;
 @ApiProperty({example:'KT-R-001'}) @Transform(({value})=>typeof value==='string'?value.trim().toUpperCase():value) @IsString() @Matches(/^[A-Z0-9][A-Z0-9-]{2,39}$/) employeeCode!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}
