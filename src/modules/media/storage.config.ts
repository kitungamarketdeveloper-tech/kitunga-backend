export function storageConfig(env:NodeJS.ProcessEnv){
 const provider=env.STORAGE_PROVIDER??'disabled';
 if(!['disabled','s3'].includes(provider))throw new Error('Invalid STORAGE_PROVIDER');
 if(provider==='disabled')return null;
 const required=(k:string)=>{const v=env[k]?.trim();if(!v)throw new Error(`Missing ${k}`);return v;};
 const endpoint=required('S3_ENDPOINT');const url=new URL(endpoint);
 if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw new Error('Invalid S3_ENDPOINT');
 const bucket=required('S3_MEDIA_BUCKET'),kycBucket=required('S3_KYC_BUCKET');
 for(const b of [bucket,kycBucket])if(!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(b))throw new Error('Invalid bucket name');
 if(bucket===kycBucket)throw new Error('Separate KYC bucket required');
 return {endpoint,bucket,kycBucket,region:required('S3_REGION'),tenantId:required('S3_TENANT_ID'),accessKeyId:required('S3_ACCESS_KEY_ID'),secretAccessKey:required('S3_SECRET_ACCESS_KEY')};
}
