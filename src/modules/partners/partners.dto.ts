import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMinSize,ArrayMaxSize,IsArray,ValidateNested, IsUUID, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { KYC_STATUSES, PARTNER_ROLES, VEHICLE_TYPES } from './partner.policy';
import { DOCUMENT_KINDS,type DocumentKind } from './kyc-document.policy';
const trim=({value}:{value:unknown})=>typeof value==='string'?value.trim():value;
class BaseProfileDto {
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) firstName!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) lastName!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) commune!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(250) address!:string;
 @ApiProperty() @IsNumber({allowNaN:false,allowInfinity:false}) @Min(-90) @Max(90) latitude!:number;
 @ApiProperty() @IsNumber({allowNaN:false,allowInfinity:false}) @Min(-180) @Max(180) longitude!:number;
}
export class FarmerProfileDto {
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) firstName!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) lastName!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(180) farmName!:string;
 @ApiPropertyOptional({nullable:true}) @IsOptional() @Transform(trim) @IsString() @MaxLength(1000) farmDescription?:string|null;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) pickupCity!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) commune!:string;
 @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(250) address!:string;
 @ApiPropertyOptional({nullable:true}) @IsOptional() @Transform(trim) @IsString() @MaxLength(250) pickupLandmark?:string|null;
 @ApiPropertyOptional({nullable:true}) @IsOptional() @Transform(trim) @IsString() @MaxLength(500) pickupInstructions?:string|null;
 @ApiPropertyOptional({nullable:true}) @IsOptional() @IsNumber({allowNaN:false,allowInfinity:false}) @Min(-90) @Max(90) latitude?:number|null;
 @ApiPropertyOptional({nullable:true}) @IsOptional() @IsNumber({allowNaN:false,allowInfinity:false}) @Min(-180) @Max(180) longitude?:number|null;
}
export class RiderProfileDto extends BaseProfileDto {
 @ApiProperty({enum:[...VEHICLE_TYPES]}) @IsIn([...VEHICLE_TYPES]) vehicleType!:typeof VEHICLE_TYPES[number];
 @ApiPropertyOptional({nullable:true}) @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(30) vehiclePlate?:string|null;
}
export class KycDocumentDto {
 @ApiProperty({enum:[...DOCUMENT_KINDS]}) @IsIn([...DOCUMENT_KINDS]) kind!:DocumentKind;
 @ApiProperty() @IsUUID() mediaId!:string;
}
export class KycSubmitDto {
 @ApiProperty({type:[KycDocumentDto]}) @IsArray() @ArrayMinSize(2) @ArrayMaxSize(6) @ValidateNested({each:true}) @Type(()=>KycDocumentDto) documents!:KycDocumentDto[];
}
export class KycDocumentReviewDto {
 @ApiProperty({enum:['APPROVED','REJECTED']}) @IsIn(['APPROVED','REJECTED']) decision!:'APPROVED'|'REJECTED';
 @ApiProperty() @Transform(trim) @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}
export class KycReviewDto {
 @ApiProperty({enum:['APPROVED','REJECTED','CHANGES_REQUESTED']}) @IsIn(['APPROVED','REJECTED','CHANGES_REQUESTED']) decision!:'APPROVED'|'REJECTED'|'CHANGES_REQUESTED';
 @ApiProperty() @Transform(trim) @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}
export class PartnerQueryDto {
 @ApiPropertyOptional({default:1}) @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @ApiPropertyOptional({default:20}) @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
 @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @MaxLength(100) search?:string;
}
export class KycQueryDto extends PartnerQueryDto {
 @ApiPropertyOptional({enum:[...PARTNER_ROLES]}) @IsOptional() @IsIn([...PARTNER_ROLES]) role?:typeof PARTNER_ROLES[number];
 @ApiPropertyOptional({enum:[...KYC_STATUSES]}) @IsOptional() @IsIn([...KYC_STATUSES]) status?:typeof KYC_STATUSES[number];
}
