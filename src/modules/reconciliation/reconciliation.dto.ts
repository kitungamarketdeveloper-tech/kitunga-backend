import { ApiProperty,ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize,IsArray,IsBoolean,IsIn,IsInt,IsISO8601,IsOptional,IsString,Matches,Max,MaxLength,Min,MinLength,ValidateNested } from 'class-validator';
class StatementLineDto{
 @ApiProperty({enum:['IN','OUT']}) @IsIn(['IN','OUT']) direction!:string;
 @ApiProperty() @IsString() @MinLength(1) @MaxLength(128) providerReference!:string;
 @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(128) merchantId?:string;
 @ApiProperty() @IsString() @Matches(/^[1-9][0-9]{0,15}$/) amount!:string;
 @ApiProperty() @IsISO8601({strict:true}) @Matches(/(?:Z|[+-]\d{2}:\d{2})$/) occurredAt!:string;
}
export class StatementDto{
 @ApiProperty({enum:['mock','cinetpay','flexpaie']}) @IsIn(['mock','cinetpay','flexpaie']) provider!:string;
 @ApiProperty({enum:['USD','CDF']}) @IsIn(['USD','CDF']) currency!:string;
 @ApiProperty() @IsISO8601({strict:true}) @Matches(/(?:Z|[+-]\d{2}:\d{2})$/) periodStart!:string;
 @ApiProperty() @IsISO8601({strict:true}) @Matches(/(?:Z|[+-]\d{2}:\d{2})$/) periodEnd!:string;
 @ApiProperty() @IsBoolean() complete!:boolean;
 @ApiProperty() @IsString() @MinLength(1) @MaxLength(128) sourceReference!:string;
 @ApiProperty({type:[StatementLineDto]}) @IsArray() @ArrayMaxSize(500) @ValidateNested({each:true}) @Type(()=>StatementLineDto) lines!:StatementLineDto[];
}
export class ReconciliationQuery{
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
 @ApiPropertyOptional({enum:['USD','CDF']}) @IsOptional() @IsIn(['USD','CDF']) currency?:string;
 @ApiPropertyOptional({enum:['mock','cinetpay','flexpaie']}) @IsOptional() @IsIn(['mock','cinetpay','flexpaie']) provider?:string;
 @ApiPropertyOptional({enum:['OPEN','REVIEWED']}) @IsOptional() @IsIn(['OPEN','REVIEWED']) review?:string;
}
export class ReviewDto{
 @ApiProperty() @IsString() @MinLength(5) @MaxLength(500) note!:string;
}
