export function customerSegments(businessName:string|null):('B2C'|'B2B')[]{return businessName===null?['B2C']:['B2C','B2B'];}
export function validBusinessPair(name:string|null,type:string|null):boolean{return (name===null)===(type===null);}
