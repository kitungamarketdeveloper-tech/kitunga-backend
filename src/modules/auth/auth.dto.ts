import { IsString, Matches, MinLength, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
export class PhoneDto {
  @ApiProperty({example:'+243812345678'}) @IsString() @Matches(/^\+243[1-9]\d{8}$/) phone!: string;
}
export class OtpDto extends PhoneDto {
  @ApiProperty({example:'1234'}) @IsString() @Matches(/^\d{4}$/) otp!: string;
}
export class PinDto extends PhoneDto {
  @ApiProperty({example:'4826'}) @IsString() @Matches(/^\d{4}$/) pin!: string;
}
export class EnrollDto extends PinDto {
  @ApiProperty({example:'Jean Kabongo'}) @Transform(({value})=>typeof value==='string'?value.trim():value) @IsString() @MinLength(1) @MaxLength(120) displayName!: string;
  @ApiProperty() @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) ticket!: string;
}
export class RefreshDto {
  @ApiProperty() @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) refreshToken!: string;
}

export class ResetPinDto extends PinDto {
  @ApiProperty() @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) ticket!: string;
}
