import { ApiProperty,ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn,IsInt,IsOptional,IsString,IsUUID,Max,MaxLength,Min,MinLength } from 'class-validator';
import { OrderQueryDto } from './checkout.dto';
import { PREPARATION_STATES } from './preparation.policy';
export class FarmerPreparationDto{
 @ApiProperty({enum:['START','READY','REPORT_ISSUE']}) @IsIn(['START','READY','REPORT_ISSUE']) action!:'START'|'READY'|'REPORT_ISSUE';
 @ApiProperty() @IsUUID() requestId!:string;
 @ApiProperty() @IsInt() @Min(0) @Max(2000000000) expectedRevision!:number;
 @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(5) @MaxLength(500) reason?:string;
}
export class ResumePreparationDto{
 @ApiProperty() @IsUUID() requestId!:string;
 @ApiProperty() @IsInt() @Min(0) @Max(2000000000) expectedRevision!:number;
 @ApiProperty() @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}
export class FarmerOrderQueryDto extends OrderQueryDto{
 @ApiPropertyOptional({enum:[...PREPARATION_STATES]}) @IsOptional() @IsIn([...PREPARATION_STATES]) preparationStatus?:string;
}
