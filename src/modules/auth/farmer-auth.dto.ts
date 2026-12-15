import { IsString, Matches, MinLength, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { PhoneDto } from './auth.dto';
const trim=({value}:{value:unknown})=>typeof value==='string'?value.trim():value;
export class FarmerPasswordDto extends PhoneDto {
 @ApiProperty({minLength:8,maxLength:128,writeOnly:true}) @IsString() @MinLength(8) @MaxLength(128) password!:string;
}
export class FarmerTicketDto extends FarmerPasswordDto {
 @ApiProperty({writeOnly:true}) @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) ticket!:string;
}
export class FarmerEnrollDto extends FarmerTicketDto {
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) firstName!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) lastName!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(180) farmName!:string;
}
