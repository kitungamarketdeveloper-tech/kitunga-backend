import { ApiProperty,ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn,IsInt,IsOptional,IsString,IsUUID,Matches,Max,MaxLength,Min,MinLength } from 'class-validator';
import { Type } from 'class-transformer';
import { INCIDENT_KINDS } from './delivery-confirmation.policy';
export class OtpRequestDto{
 @ApiProperty() @IsUUID() requestId!:string;
}
export class OtpVerifyDto extends OtpRequestDto{
 @ApiProperty() @IsUUID() issueId!:string;
 @ApiProperty({description:'Code de remise à quatre chiffres'}) @IsString() @Matches(/^\d{4}$/) code!:string;
 @ApiProperty() @IsInt() @Min(1) @Max(2000000000) expectedRevision!:number;
}
export class IncidentDto extends OtpRequestDto{
 @ApiProperty({enum:[...INCIDENT_KINDS]}) @IsIn([...INCIDENT_KINDS]) kind!:typeof INCIDENT_KINDS[number];
 @ApiProperty() @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}
export class ResolveIncidentDto{
 @ApiProperty() @IsString() @MinLength(5) @MaxLength(500) resolution!:string;
}
export class IncidentQuery{
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
 @ApiPropertyOptional({enum:['OPEN','RESOLVED']}) @IsOptional() @IsIn(['OPEN','RESOLVED']) status?:string;
}
