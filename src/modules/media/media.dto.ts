import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { PURPOSES, type Purpose } from './media.policy';
export class UploadMediaDto {
 @ApiProperty({enum:[...PURPOSES]}) @IsIn([...PURPOSES]) purpose!:Purpose;
}
