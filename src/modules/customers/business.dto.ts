import { ApiProperty,ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn,IsInt,IsOptional,Min,Max,IsUUID,IsString,MinLength,MaxLength,IsArray,ArrayMinSize,ArrayMaxSize,ValidateNested } from 'class-validator';
export class BusinessQueueDto{
 @ApiPropertyOptional({default:1}) @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @ApiPropertyOptional({default:20}) @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
 @ApiPropertyOptional({enum:['PENDING','APPROVED','REJECTED','REVOKED'],default:'PENDING'}) @IsOptional() @IsIn(['PENDING','APPROVED','REJECTED','REVOKED']) status='PENDING';
}

import { BUSINESS_DOCUMENT_KINDS,type BusinessDocumentKind } from './business-documents.policy';
export class BusinessDocumentDto{
 @ApiProperty({enum:[...BUSINESS_DOCUMENT_KINDS]}) @IsIn([...BUSINESS_DOCUMENT_KINDS]) kind!:BusinessDocumentKind;
 @ApiProperty() @IsUUID() mediaId!:string;
}
export class BusinessSubmitDto{
 @ApiProperty({type:[BusinessDocumentDto]}) @IsArray() @ArrayMinSize(2) @ArrayMaxSize(3) @ValidateNested({each:true}) @Type(()=>BusinessDocumentDto) documents!:BusinessDocumentDto[];
}
export class BusinessDocumentReviewDto{
 @ApiProperty({enum:['APPROVED','REJECTED']}) @IsIn(['APPROVED','REJECTED']) decision!:'APPROVED'|'REJECTED';
 @ApiProperty() @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}
