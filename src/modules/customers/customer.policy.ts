export function customerSegments(businessName:string|null):('B2C'|'B2B')[]{return businessName===null?['B2C']:['B2C','B2B'];}
export function validBusinessPair(name:string|null,type:string|null):boolean{return (name===null)===(type===null);}

type ProfileFields={displayName:string|null;firstName:string|null;lastName:string|null;email:string|null;businessName:string|null;businessType:string|null;language:string};
type ProfileInput={displayName?:string;firstName?:string|null;lastName?:string|null;email?:string|null;businessName?:string|null;businessType?:string|null;language?:string};
function keep<T>(input:T|undefined,previous:T){return input===undefined?previous:input;}
export function mergeProfile(input:ProfileInput,previous:ProfileFields|null):ProfileFields{
 const firstName=keep(input.firstName,previous?.firstName??null),lastName=keep(input.lastName,previous?.lastName??null);
 const displayName=keep(input.displayName,previous?.displayName??null)??([firstName,lastName].filter(Boolean).join(' ')||null);
 return {displayName,firstName,lastName,email:keep(input.email,previous?.email??null),businessName:keep(input.businessName,previous?.businessName??null),businessType:keep(input.businessType,previous?.businessType??null),language:keep(input.language,previous?.language??'fr')};
}
export type AddressFields={id:string;customerId:string;label:string;city:string|null;commune:string;neighborhood:string|null;street:string;parcelNumber:string|null;recipientName:string|null;recipientPhone:string|null;instructions:string|null;landmark:string|null;latitude:number|null;longitude:number|null};
export function validCoordinatePair(latitude:number|null|undefined,longitude:number|null|undefined){
 if(latitude==null||longitude==null)return latitude==null&&longitude==null;
 return Number.isFinite(latitude)&&Number.isFinite(longitude)&&latitude>=-90&&latitude<=90&&longitude>=-180&&longitude<=180;
}
export function addressComplete(a:AddressFields){
 return [a.label,a.city,a.commune,a.neighborhood,a.street,a.parcelNumber,a.recipientName].every(v=>typeof v==='string'&&v.trim().length>0)&&typeof a.recipientPhone==='string'&&/^\+243[1-9]\d{8}$/.test(a.recipientPhone)&&validCoordinatePair(a.latitude,a.longitude);
}
export function addressView<T extends AddressFields>(a:T){
 return {...a,complete:addressComplete(a),hasCoordinates:a.latitude!==null&&a.longitude!==null&&validCoordinatePair(a.latitude,a.longitude)};
}
export function deliverySnapshot(a:AddressFields){
 if(!addressComplete(a))throw new Error('Adresse incomplète');
 // Only immutable scalar values; no reference to mutable address object or authentication phone.
 return {sourceAddressId:a.id,label:a.label,city:a.city!,commune:a.commune,neighborhood:a.neighborhood!,street:a.street,parcelNumber:a.parcelNumber!,recipientName:a.recipientName!,recipientPhone:a.recipientPhone!,instructions:a.instructions,landmark:a.landmark,latitude:a.latitude,longitude:a.longitude};
}
