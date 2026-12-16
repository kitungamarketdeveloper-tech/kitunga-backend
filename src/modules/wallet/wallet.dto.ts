import { ApiProperty,ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn,IsInt,IsOptional,IsString,Matches,Max,Min } from 'class-validator';
import { WALLET_KINDS } from './wallet.policy';
export class WalletCurrencyQuery {
 @ApiPropertyOptional({enum:['USD','CDF']}) @IsOptional() @IsIn(['USD','CDF']) currency?:string;
}
export class WalletHistoryQuery extends WalletCurrencyQuery {
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
 @ApiPropertyOptional({enum:[...WALLET_KINDS]}) @IsOptional() @IsIn([...WALLET_KINDS]) kind?:string;
}
export class CommissionRuleQuery extends WalletCurrencyQuery {
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
 @ApiPropertyOptional({enum:['B2C','B2B']}) @IsOptional() @IsIn(['B2C','B2B']) segment?:string;
}
export class CommissionRuleDto {
 @ApiProperty({enum:['B2C','B2B']}) @IsIn(['B2C','B2B']) segment!:string;
 @ApiProperty({enum:['USD','CDF']}) @IsIn(['USD','CDF']) currency!:string;
 @ApiProperty() @IsString() @Matches(/^(0|[1-9][0-9]{0,15})$/) fixedFee!:string;
 @ApiProperty({description:'Points de base : 500 = 5 %'}) @IsInt() @Min(0) @Max(10000) rateBps!:number;
}
