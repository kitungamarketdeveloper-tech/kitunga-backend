import { ApiProperty,ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMinSize,ArrayMaxSize,IsArray,IsBoolean,IsIn,IsInt,IsOptional,IsString,IsUUID,Matches,Max,MaxLength,Min,MinLength } from 'class-validator';
export class ZoneDto{
 @ApiProperty() @IsString() @Matches(/^[A-Z][A-Z0-9_-]{1,39}$/) code!:string;
 @ApiProperty() @IsString() @MinLength(2) @MaxLength(100) name!:string;
 @ApiProperty({description:'Anneau fermé [longitude,latitude], 4–501 points'}) @IsArray() @ArrayMinSize(4) @ArrayMaxSize(501) ring!:number[][];
 @ApiProperty() @IsInt() @Min(0) @Max(10000) priority!:number;
 @ApiProperty() @IsBoolean() active!:boolean;
}
export class ZoneUpdateDto extends ZoneDto {
 @ApiProperty() @IsInt() @Min(1) @Max(2000000000) expectedRevision!:number;
}
export class TariffDto {
 @ApiProperty() @IsUUID() originZoneId!:string;
 @ApiProperty() @IsUUID() destinationZoneId!:string;
 @ApiProperty({enum:['B2C','B2B']}) @IsIn(['B2C','B2B']) segment!:string;
 @ApiProperty({enum:['USD','CDF']}) @IsIn(['USD','CDF']) currency!:string;
 @ApiProperty() @IsString() @Matches(/^(0|[1-9][0-9]{0,15})$/) fixedFee!:string;
 @ApiProperty() @IsString() @Matches(/^(0|[1-9][0-9]{0,15})$/) perKmFee!:string;
 @ApiProperty() @IsString() @Matches(/^(0|[1-9][0-9]{0,15})$/) minFee!:string;
 @ApiPropertyOptional({nullable:true}) @IsOptional() @IsString() @Matches(/^(0|[1-9][0-9]{0,15})$/) maxFee?:string|null;
 @ApiProperty() @IsInt() @Min(1) @Max(20000000) maxDistanceMeters!:number;
}
