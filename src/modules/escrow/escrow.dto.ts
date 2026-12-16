import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn,IsInt,IsOptional,IsUUID,Max,Min } from 'class-validator';
export class EscrowQuery{
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
 @ApiPropertyOptional({enum:['HELD','RELEASED','DISPUTED']}) @IsOptional() @IsIn(['HELD','RELEASED','DISPUTED']) state?:string;
 @ApiPropertyOptional({enum:['USD','CDF']}) @IsOptional() @IsIn(['USD','CDF']) currency?:string;
 @ApiPropertyOptional() @IsOptional() @IsUUID() paymentId?:string;
}
