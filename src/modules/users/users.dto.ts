import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type,Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { PERMISSIONS, ROLES, type Permission, type Role } from '../roles/permissions';
export class ListUsersDto {
  @ApiPropertyOptional({default:1}) @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
  @ApiPropertyOptional({default:20}) @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
  @ApiPropertyOptional({enum:[...ROLES]}) @IsOptional() @IsIn([...ROLES]) role?:Role;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) phone?:string;
  @ApiPropertyOptional() @IsOptional() @Transform(({value})=>typeof value==='string'?value.trim():value) @IsString() @MaxLength(100) search?:string;
  @ApiPropertyOptional({enum:['ACTIVE','SUSPENDED','PENDING_ACTIVATION']}) @IsOptional() @IsIn(['ACTIVE','SUSPENDED','PENDING_ACTIVATION']) status?:'ACTIVE'|'SUSPENDED'|'PENDING_ACTIVATION';
}
export class ReasonDto {
  @ApiProperty() @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}
export class StatusDto extends ReasonDto {
  @ApiProperty() @IsBoolean() active!:boolean;
}
export class RoleDto extends ReasonDto {
  @ApiProperty({enum:[...ROLES]}) @IsIn([...ROLES]) role!:Role;
}
export class PermissionsDto extends ReasonDto {
  @ApiProperty({enum:[...PERMISSIONS],isArray:true}) @IsArray() @ArrayUnique() @ArrayMaxSize(PERMISSIONS.length) @IsIn([...PERMISSIONS],{each:true}) permissions!:Permission[];
}

export class SessionQueryDto {
 @ApiPropertyOptional({default:1}) @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @ApiPropertyOptional({default:20}) @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
 @ApiPropertyOptional({enum:['ACTIVE','EXPIRED','REVOKED']}) @IsOptional() @IsIn(['ACTIVE','EXPIRED','REVOKED']) status?:'ACTIVE'|'EXPIRED'|'REVOKED';
}
export class LoginEventQueryDto {
 @ApiPropertyOptional({default:1}) @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @ApiPropertyOptional({default:20}) @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
 @ApiPropertyOptional({enum:[...ROLES]}) @IsOptional() @IsIn([...ROLES]) role?:Role;
 @ApiPropertyOptional({enum:['SUCCESS','FAILED','LOCKED','MFA_REQUIRED','REPLAY']}) @IsOptional() @IsIn(['SUCCESS','FAILED','LOCKED','MFA_REQUIRED','REPLAY']) outcome?:'SUCCESS'|'FAILED'|'LOCKED'|'MFA_REQUIRED'|'REPLAY';
}
