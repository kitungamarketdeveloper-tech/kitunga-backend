import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn,IsInt,IsOptional,IsString,IsUUID,Max,MaxLength,Min } from 'class-validator';
import { ACCOUNT_KINDS,SOURCE_TYPES } from './ledger.policy';
class LedgerPage{
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
 @ApiPropertyOptional({enum:['USD','CDF']}) @IsOptional() @IsIn(['USD','CDF']) currency?:string;
}
export class LedgerAccountQuery extends LedgerPage{
 @ApiPropertyOptional({enum:[...ACCOUNT_KINDS]}) @IsOptional() @IsIn([...ACCOUNT_KINDS]) kind?:string;
 @ApiPropertyOptional() @IsOptional() @IsUUID() ownerId?:string;
 @ApiPropertyOptional() @IsOptional() @IsUUID() checkoutId?:string;
}
export class LedgerJournalQuery extends LedgerPage{
 @ApiPropertyOptional({enum:[...SOURCE_TYPES]}) @IsOptional() @IsIn([...SOURCE_TYPES]) sourceType?:string;
 @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(128) sourceId?:string;
 @ApiPropertyOptional() @IsOptional() @IsUUID() accountId?:string;
}
