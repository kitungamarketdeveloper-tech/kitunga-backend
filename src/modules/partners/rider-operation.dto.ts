import { ApiProperty,ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean,IsISO8601,IsNumber,IsOptional,IsString,Max,MaxLength,Min,MinLength } from 'class-validator';
const trim=({value}:{value:unknown})=>typeof value==='string'?value.trim():value;
export class RiderAvailabilityDto{
 @ApiProperty() @IsBoolean() available!:boolean;
}
export class RiderLocationDto{
 @ApiProperty() @IsNumber({allowNaN:false,allowInfinity:false}) @Min(-90) @Max(90) latitude!:number;
 @ApiProperty() @IsNumber({allowNaN:false,allowInfinity:false}) @Min(-180) @Max(180) longitude!:number;
 @ApiPropertyOptional({description:'Précision déclarée en mètres'}) @IsOptional() @IsNumber({allowNaN:false,allowInfinity:false}) @Min(0) @Max(10000) accuracy?:number;
 @ApiProperty({description:'Date ISO 8601 avec fuseau'}) @IsISO8601({strict:true,strictSeparator:true}) @MaxLength(40) observedAt!:string;
}
export class RiderZoneDto{
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(120) zone!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}
