import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn,IsInt,IsOptional,Min,Max } from 'class-validator';
export class BusinessQueueDto{
 @ApiPropertyOptional({default:1}) @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @ApiPropertyOptional({default:20}) @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
 @ApiPropertyOptional({enum:['PENDING','APPROVED','REJECTED','REVOKED'],default:'PENDING'}) @IsOptional() @IsIn(['PENDING','APPROVED','REJECTED','REVOKED']) status='PENDING';
}
