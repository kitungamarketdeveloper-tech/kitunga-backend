import { ApiProperty,ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsUUID,IsBoolean,IsInt,IsOptional,IsString,IsIn,IsISO8601,Matches,Min,Max,MinLength,MaxLength } from 'class-validator';
export class BindMediaDto{
 @ApiProperty() @IsUUID() mediaId!:string;
}
export class BannerMediaDto extends BindMediaDto{
 @ApiPropertyOptional({nullable:true}) @IsOptional() @Transform(({value})=>typeof value==='string'?value.trim():value) @IsString() @MinLength(1) @MaxLength(180) title?:string|null;
 @ApiProperty() @IsInt() @Min(0) @Max(1000) position!:number;
 @ApiProperty() @IsBoolean() active!:boolean;
 @ApiPropertyOptional({enum:['ALL','B2C','B2B'],default:'ALL'}) @IsOptional() @IsIn(['ALL','B2C','B2B']) audience?:string;
 @ApiPropertyOptional({nullable:true}) @IsOptional() @IsISO8601({strict:true}) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) startsAt?:string|null;
 @ApiPropertyOptional({nullable:true}) @IsOptional() @IsISO8601({strict:true}) @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) endsAt?:string|null;
}

export class BannerQueryDto{
 @ApiPropertyOptional({enum:['B2C','B2B'],default:'B2C'}) @IsOptional() @IsIn(['B2C','B2B']) segment='B2C';
}
