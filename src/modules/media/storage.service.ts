import { Injectable, ServiceUnavailableException, OnModuleDestroy } from '@nestjs/common';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { storageConfig } from './storage.config';
import type { Purpose } from './media.policy';
@Injectable()
export class StorageService implements OnModuleDestroy {
 private readonly config=storageConfig(process.env);
 private readonly client=this.config?new S3Client({endpoint:this.config.endpoint,region:this.config.region,forcePathStyle:true,credentials:{accessKeyId:this.config.accessKeyId,secretAccessKey:this.config.secretAccessKey},requestChecksumCalculation:'WHEN_REQUIRED',responseChecksumValidation:'WHEN_REQUIRED',maxAttempts:2}):null;
 private ready(){if(!this.config||!this.client)throw new ServiceUnavailableException('Stockage désactivé');return {config:this.config,client:this.client};}
 bucket(purpose:Purpose){const {config}=this.ready();return purpose==='KYC'?config.kycBucket:config.bucket;}
 async put(bucket:string,key:string,body:Buffer,mime:string){const {client}=this.ready();try{await client.send(new PutObjectCommand({Bucket:bucket,Key:key,Body:body,ContentType:mime,CacheControl:'private, no-store'}),{abortSignal:AbortSignal.timeout(20000)});}catch{throw new ServiceUnavailableException('Stockage indisponible');}}
 enabled(){return !!this.client;}
 async remove(bucket:string,key:string){const {client}=this.ready();try{await client.send(new DeleteObjectCommand({Bucket:bucket,Key:key}),{abortSignal:AbortSignal.timeout(20000)});}catch{throw new ServiceUnavailableException('Stockage indisponible');}}
 async url(bucket:string,key:string,inline=false){const {client}=this.ready();return getSignedUrl(client,new GetObjectCommand({Bucket:bucket,Key:key,ResponseContentDisposition:inline?'inline':'attachment',ResponseCacheControl:'private, no-store'}),{expiresIn:60});}
 onModuleDestroy(){this.client?.destroy();}
}
