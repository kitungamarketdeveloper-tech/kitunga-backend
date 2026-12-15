import { ApiProperty,ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsUUID,IsBoolean,IsInt,IsOptional,IsString,Min,Max,MinLength,MaxLength } from 'class-validator';
export class BindMediaDto{
 @ApiProperty() @IsUUID() mediaId!:string;
}
export class BannerMediaDto extends BindMediaDto{
 @ApiPropertyOptional({nullable:true}) @IsOptional() @Transform(({value})=>typeof value==='string'?value.trim():value) @IsString() @MinLength(1) @MaxLength(180) title?:string|null;
 @ApiProperty() @IsInt() @Min(0) @Max(1000) position!:number;
 @ApiProperty() @IsBoolean() active!:boolean;
}
