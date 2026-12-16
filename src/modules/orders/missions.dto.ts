import { ApiProperty,ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn,IsInt,IsOptional,IsString,IsUUID,Max,MaxLength,Min,MinLength } from 'class-validator';
import { MISSION_STATES,JOURNEY_ACTIONS } from './mission.policy';
export class MissionQuery{
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
 @ApiPropertyOptional() @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
 @ApiPropertyOptional({enum:MISSION_STATES}) @IsOptional() @IsIn(MISSION_STATES) status?:string;
}
export class CandidateQuery{
 @ApiPropertyOptional({default:10000}) @IsOptional() @Type(()=>Number) @IsInt() @Min(100) @Max(50000) radiusMeters=10000;
}
export class AssignMissionDto{
 @ApiProperty() @IsUUID() riderId!:string;
 @ApiProperty() @IsUUID() requestId!:string;
 @ApiPropertyOptional() @IsOptional() @IsUUID() replacesMissionId?:string;
 @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(5) @MaxLength(500) reason?:string;
}
export class MissionRevisionDto{
 @ApiProperty() @IsUUID() requestId!:string;
 @ApiProperty() @IsInt() @Min(1) @Max(2000000000) expectedRevision!:number;
}
export class RiderMissionDecisionDto extends MissionRevisionDto{
 @ApiProperty({enum:['ACCEPT','REJECT']}) @IsIn(['ACCEPT','REJECT']) action!:'ACCEPT'|'REJECT';
 @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(5) @MaxLength(500) reason?:string;
}
export class RevokeMissionDto extends MissionRevisionDto{
 @ApiProperty() @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}

export class JourneyDto extends MissionRevisionDto{
 @ApiProperty({enum:[...JOURNEY_ACTIONS]}) @IsIn([...JOURNEY_ACTIONS]) action!:typeof JOURNEY_ACTIONS[number];
}
export class HandoverDto extends MissionRevisionDto{
 @ApiProperty() @IsUUID() missionId!:string;
}
